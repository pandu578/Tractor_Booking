import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Service } from '../models/Service.ts';
import { TractorSettings } from '../models/TractorSettings.ts';
import { Customer } from '../models/Customer.ts';
import { Booking } from '../models/Booking.ts';
import { generateBookingCode, roundCurrency } from '../utils/ledger.ts';

export const publicRouter = Router();

function normalizeMobile(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

const createOnlineBookingSchema = z.object({
  customerName: z.string().trim().min(2, 'Enter farmer full name').max(120),
  mobile: z
    .string()
    .transform((v) => normalizeMobile(v))
    .refine((v) => /^\d{10}$/.test(v), 'Mobile number must be exactly 10 digits'),
  village: z.string().trim().min(2, 'Enter village name').max(120),
  bookingDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid booking date'),
  serviceId: z.string().trim().refine((id) => mongoose.Types.ObjectId.isValid(id), {
    message: 'Select a valid tractor service',
  }),
});

publicRouter.get('/info', async (_req, res) => {
  try {
    const [services, settings] = await Promise.all([
      Service.find({ isActive: true })
        .select('_id name hourlyRate description')
        .sort({ name: 1 })
        .lean(),
      TractorSettings.findOne({ key: 'massey-ferguson-745' })
        .select('tractorModel isAvailable availabilityNote')
        .lean(),
    ]);

    res.json({
      businessName: 'Vijay Tractor Service',
      tractor: settings ?? {
        tractorModel: 'Massey Ferguson 745',
        isAvailable: true,
        availabilityNote: 'Ready for field bookings.',
      },
      services,
    });
  } catch (err) {
    console.error('Public info error:', err);
    res.status(500).json({ error: 'Unable to load service details.' });
  }
});

publicRouter.post('/bookings', async (req, res) => {
  try {
    const parsed = createOnlineBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid booking details.' });
      return;
    }

    const { customerName, mobile, village, bookingDate, serviceId } = parsed.data;

    const settings = await TractorSettings.findOne({ key: 'massey-ferguson-745' }).lean();
    if (settings && !settings.isAvailable) {
      res.status(409).json({
        error:
          settings.availabilityNote ||
          'Massey Ferguson 745 is currently unavailable for online bookings. Please check back soon.',
      });
      return;
    }

    const service = await Service.findOne({ _id: serviceId, isActive: true }).lean();
    if (!service) {
      res.status(404).json({ error: 'Selected service is not currently available.' });
      return;
    }

    let customer = await Customer.findOne({ mobile });
    if (!customer) {
      customer = await Customer.create({
        name: customerName,
        mobile,
        village,
      });
    } else if (customer.name !== customerName || customer.village !== village) {
      customer.name = customerName;
      customer.village = village;
      await customer.save();
    }

    const bookingCode = await generateBookingCode();
    const booking = await Booking.create({
      bookingCode,
      customerId: customer._id,
      serviceId: service._id,
      serviceName: service.name,
      hourlyRateSnapshot: service.hourlyRate,
      source: 'ONLINE',
      bookingDate,
      preferredTime: '',
      status: 'Pending',
      notes: '',
    });

    res.status(201).json({
      message: 'Booking request submitted successfully.',
      booking: {
        bookingCode: booking.bookingCode,
        customerName: customer.name,
        mobile: customer.mobile,
        village: customer.village,
        serviceName: booking.serviceName,
        hourlyRateSnapshot: booking.hourlyRateSnapshot,
        bookingDate: booking.bookingDate,
        status: booking.status,
        tractorModel: 'Massey Ferguson 745',
      },
    });
  } catch (err) {
    console.error('Online booking error:', err);
    res.status(500).json({ error: 'Failed to create booking. Please try again.' });
  }
});

publicRouter.get('/status/:mobile', async (req, res) => {
  try {
    const mobile = normalizeMobile(req.params.mobile);
    if (!/^\d{10}$/.test(mobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }

    const customer = await Customer.findOne({ mobile })
      .select('name mobile village')
      .lean();

    if (!customer) {
      res.status(404).json({
        error: 'No bookings found for this mobile number. Check the digits and try again.',
      });
      return;
    }

    const bookings = await Booking.find({ customerId: customer._id })
      .sort({ createdAt: -1 })
      .select(
        'bookingCode serviceName hourlyRateSnapshot bookingDate status finalBillableMinutes finalAmount paidAmount paymentStatus createdAt'
      )
      .lean();

    const sanitizedBookings = bookings.map((b) => {
      const base = {
        bookingCode: b.bookingCode,
        serviceName: b.serviceName,
        bookingDate: b.bookingDate,
        status: b.status,
        createdAt: b.createdAt,
      };

      if (b.status === 'Completed') {
        const pendingBalance = roundCurrency(Math.max(0, (b.finalAmount ?? 0) - (b.paidAmount ?? 0)));
        return {
          ...base,
          bill: {
            finalBillableMinutes: b.finalBillableMinutes,
            hourlyRate: b.hourlyRateSnapshot,
            finalAmount: roundCurrency(b.finalAmount ?? 0),
            paidAmount: roundCurrency(b.paidAmount ?? 0),
            pendingBalance,
            paymentStatus: b.paymentStatus,
          },
        };
      }

      return base;
    });

    res.json({
      customer: {
        name: customer.name,
        mobile: customer.mobile,
        village: customer.village,
      },
      bookings: sanitizedBookings,
    });
  } catch (err) {
    console.error('Public status lookup error:', err);
    res.status(500).json({ error: 'Unable to fetch booking status right now.' });
  }
});
