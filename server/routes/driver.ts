import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { Booking } from '../models/Booking.ts';
import { Customer } from '../models/Customer.ts';
import { Payment } from '../models/Payment.ts';
import { Service } from '../models/Service.ts';
import {
  generateBookingCode,
  recalculateCustomerLedger,
  roundCurrency,
} from '../utils/ledger.ts';

export const driverRouter = Router();

driverRouter.use(requireAuth, requireRole('driver'));

function normalizeMobile(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

const createFieldBookingSchema = z.object({
  customerName: z.string().trim().min(2, 'Enter farmer name').max(120),
  mobile: z
    .string()
    .transform((v) => normalizeMobile(v))
    .refine((v) => /^\d{10}$/.test(v), 'Mobile number must be exactly 10 digits'),
  village: z.string().trim().min(2, 'Enter village name').max(120),
  serviceId: z.string().trim().refine((id) => mongoose.Types.ObjectId.isValid(id), {
    message: 'Select a valid service',
  }),
  startImmediately: z.boolean().optional().default(true),
});

const completeJobSchema = z.object({
  mode: z.enum(['auto', 'manual']).optional().default('auto'),
  hours: z.number().int().min(0, 'Hours cannot be negative').max(100).optional(),
  minutes: z.number().int().min(0, 'Minutes must be 0 to 59').max(59).optional(),
});

const collectPaymentSchema = z.object({
  amount: z.number().positive('Enter a payment amount greater than ₹0').max(10000000),
  paymentMode: z.enum(['Cash', 'UPI']),
  notes: z.string().trim().max(300).optional().default(''),
});

function sanitizeBookingForDriver(booking: Record<string, unknown>) {
  const customer = booking.customerId as
    | { name?: string; mobile?: string; village?: string }
    | null
    | undefined;

  return {
    id: String(booking._id),
    bookingCode: booking.bookingCode,
    customer: customer
      ? {
          name: customer.name ?? '',
          mobile: customer.mobile ?? '',
          village: customer.village ?? '',
        }
      : null,
    serviceName: booking.serviceName,
    hourlyRateSnapshot: booking.hourlyRateSnapshot,
    source: booking.source,
    bookingDate: booking.bookingDate,
    status: booking.status,
    workStartTime: booking.workStartTime ?? null,
    workEndTime: booking.workEndTime ?? null,
    stopwatchStartTime: booking.stopwatchStartTime,
    accumulatedSeconds: booking.accumulatedSeconds,
    isTimerRunning: booking.isTimerRunning,
    timerStopped: booking.timerStopped,
    actualDurationSeconds: booking.actualDurationSeconds,
    finalBillableMinutes: booking.finalBillableMinutes,
    finalAmount: booking.finalAmount,
    paidAmount: booking.paidAmount ?? 0,
    paymentStatus: booking.paymentStatus ?? 'Pending',
    createdAt: booking.createdAt,
  };
}

driverRouter.get('/bookings', async (_req: AuthenticatedRequest, res) => {
  try {
    const [bookings, services] = await Promise.all([
      Booking.find({
        status: { $in: ['Pending', 'Approved', 'In Progress', 'Completed'] },
      })
        .populate('customerId', 'name mobile village')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Service.find({ isActive: true })
        .select('_id name hourlyRate description')
        .sort({ name: 1 })
        .lean(),
    ]);

    res.json({
      serverTime: new Date().toISOString(),
      services,
      bookings: bookings.map((b) => sanitizeBookingForDriver(b as Record<string, unknown>)),
    });
  } catch (err) {
    console.error('Driver bookings list error:', err);
    res.status(500).json({ error: 'Unable to load assigned bookings.' });
  }
});

driverRouter.get('/customers/lookup/:mobile', async (req, res) => {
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
      res.json({ found: false, customer: null });
      return;
    }

    res.json({
      found: true,
      customer: {
        name: customer.name,
        mobile: customer.mobile,
        village: customer.village,
      },
    });
  } catch (err) {
    console.error('Driver customer lookup error:', err);
    res.status(500).json({ error: 'Unable to look up customer.' });
  }
});

driverRouter.post('/field-bookings', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = createFieldBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid field booking details.' });
      return;
    }

    const { customerName, mobile, village, serviceId, startImmediately } = parsed.data;

    const service = await Service.findOne({ _id: serviceId, isActive: true }).lean();
    if (!service) {
      res.status(404).json({ error: 'Selected service not found.' });
      return;
    }

    if (startImmediately) {
      const runningJob = await Booking.findOne({ isTimerRunning: true })
        .select('bookingCode')
        .lean();
      if (runningJob) {
        res.status(409).json({
          error: `Stopwatch is already running on job ${runningJob.bookingCode}. Pause or stop it before starting a new job on the Massey Ferguson 745.`,
        });
        return;
      }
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

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const bookingCode = await generateBookingCode();

    const booking = await Booking.create({
      bookingCode,
      customerId: customer._id,
      serviceId: service._id,
      serviceName: service.name,
      hourlyRateSnapshot: service.hourlyRate,
      source: 'FIELD',
      bookingDate: todayIso,
      preferredTime: '',
      status: startImmediately ? 'In Progress' : 'Approved',
      assignedDriverId: req.authUser?.id ?? null,
      workStartTime: startImmediately ? now : null,
      workEndTime: null,
      stopwatchStartTime: startImmediately ? now : null,
      accumulatedSeconds: 0,
      isTimerRunning: Boolean(startImmediately),
      timerStopped: false,
      notes: '',
    });

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .lean();

    res.status(201).json({
      serverTime: new Date().toISOString(),
      booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Create field booking error:', err);
    res.status(500).json({ error: 'Failed to create field booking.' });
  }
});

driverRouter.post('/bookings/:id/stopwatch/start', async (req: AuthenticatedRequest, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (
      booking.status !== 'Pending' &&
      booking.status !== 'Approved' &&
      booking.status !== 'In Progress'
    ) {
      res.status(400).json({ error: 'This booking cannot be started.' });
      return;
    }

    if (booking.timerStopped) {
      res.status(400).json({
        error: 'Work has already been stopped. Please submit completion.',
      });
      return;
    }

    if (booking.isTimerRunning) {
      const populated = await Booking.findById(booking._id)
        .populate('customerId', 'name mobile village')
        .lean();
      res.json({
        serverTime: new Date().toISOString(),
        booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
      });
      return;
    }

    const otherRunning = await Booking.findOne({
      _id: { $ne: booking._id },
      isTimerRunning: true,
    })
      .select('bookingCode')
      .lean();

    if (otherRunning) {
      res.status(409).json({
        error: `Massey Ferguson 745 is currently running job ${otherRunning.bookingCode}. Pause or complete it first.`,
      });
      return;
    }

    const now = new Date();
    booking.status = 'In Progress';
    booking.assignedDriverId = req.authUser?.id
      ? new mongoose.Types.ObjectId(req.authUser.id)
      : booking.assignedDriverId;
    if (!booking.workStartTime) {
      booking.workStartTime = now;
    }
    booking.stopwatchStartTime = now;
    booking.isTimerRunning = true;
    await booking.save();

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .lean();

    res.json({
      serverTime: new Date().toISOString(),
      booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Stopwatch start error:', err);
    res.status(500).json({ error: 'Unable to start stopwatch.' });
  }
});

driverRouter.post('/bookings/:id/stopwatch/pause', async (req: AuthenticatedRequest, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (!booking.isTimerRunning || !booking.stopwatchStartTime) {
      res.status(400).json({ error: 'Stopwatch is not currently running.' });
      return;
    }

    const elapsedSeconds = Math.max(
      0,
      Math.floor((Date.now() - booking.stopwatchStartTime.getTime()) / 1000)
    );
    booking.accumulatedSeconds = (booking.accumulatedSeconds || 0) + elapsedSeconds;
    booking.stopwatchStartTime = null;
    booking.isTimerRunning = false;
    await booking.save();

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .lean();

    res.json({
      serverTime: new Date().toISOString(),
      booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Stopwatch pause error:', err);
    res.status(500).json({ error: 'Unable to pause stopwatch.' });
  }
});

driverRouter.post('/bookings/:id/stopwatch/stop', async (req: AuthenticatedRequest, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (booking.status !== 'In Progress') {
      res.status(400).json({ error: 'Start the job stopwatch before stopping it.' });
      return;
    }

    let totalSeconds = booking.accumulatedSeconds || 0;
    if (booking.isTimerRunning && booking.stopwatchStartTime) {
      const elapsedSeconds = Math.max(
        0,
        Math.floor((Date.now() - booking.stopwatchStartTime.getTime()) / 1000)
      );
      totalSeconds += elapsedSeconds;
    }

    booking.accumulatedSeconds = totalSeconds;
    booking.actualDurationSeconds = totalSeconds;
    booking.workEndTime = new Date();
    booking.stopwatchStartTime = null;
    booking.isTimerRunning = false;
    booking.timerStopped = true;
    await booking.save();

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .lean();

    res.json({
      serverTime: new Date().toISOString(),
      booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Stopwatch stop error:', err);
    res.status(500).json({ error: 'Unable to stop stopwatch.' });
  }
});

driverRouter.post('/bookings/:id/complete', async (req: AuthenticatedRequest, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const parsed = completeJobSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid completion details.' });
      return;
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (booking.status !== 'In Progress') {
      res.status(400).json({
        error: 'Start the job first before completing it.',
      });
      return;
    }

    const now = new Date();
    let totalSeconds = booking.accumulatedSeconds || 0;
    if (booking.isTimerRunning && booking.stopwatchStartTime) {
      const elapsedSeconds = Math.max(
        0,
        Math.floor((now.getTime() - booking.stopwatchStartTime.getTime()) / 1000)
      );
      totalSeconds += elapsedSeconds;
    }

    // Lock start-to-finish duration
    booking.accumulatedSeconds = totalSeconds;
    booking.actualDurationSeconds = totalSeconds;
    booking.workEndTime = booking.workEndTime ?? now;
    booking.stopwatchStartTime = null;
    booking.isTimerRunning = false;
    booking.timerStopped = true;

    let finalBillableMinutes: number;
    let exactFinalAmount: number;

    if (
      parsed.data.mode === 'manual' &&
      typeof parsed.data.hours === 'number' &&
      typeof parsed.data.minutes === 'number'
    ) {
      finalBillableMinutes = parsed.data.hours * 60 + parsed.data.minutes;
      if (finalBillableMinutes < 1) {
        res.status(400).json({ error: 'Final billable duration must be at least 1 minute.' });
        return;
      }
      exactFinalAmount = roundCurrency(
        (finalBillableMinutes / 60) * booking.hourlyRateSnapshot
      );
    } else {
      // Auto-calculate directly from start-to-finish elapsed time
      const billableSeconds = Math.max(1, totalSeconds);
      finalBillableMinutes = Math.round((billableSeconds / 60) * 100) / 100;
      exactFinalAmount = roundCurrency(
        (billableSeconds / 3600) * booking.hourlyRateSnapshot
      );
    }

    booking.finalBillableMinutes = finalBillableMinutes;
    booking.finalAmount = exactFinalAmount;
    booking.status = 'Completed';
    booking.paymentStatus = 'Pending';
    await booking.save();

    await recalculateCustomerLedger(booking.customerId);

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .lean();

    res.json({
      message: 'Work completed and bill calculated from start to finish.',
      serverTime: new Date().toISOString(),
      booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Complete job error:', err);
    res.status(500).json({ error: 'Unable to complete job.' });
  }
});

driverRouter.post('/bookings/:id/collect-payment', async (req: AuthenticatedRequest, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const parsed = collectPaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid payment details.',
      });
      return;
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (booking.status !== 'Completed') {
      res.status(400).json({
        error: 'Complete the work first before collecting payment.',
      });
      return;
    }

    const remainingDue = roundCurrency(Math.max(0, booking.finalAmount - (booking.paidAmount || 0)));
    if (remainingDue <= 0) {
      res.status(400).json({ error: 'This job is already fully paid.' });
      return;
    }

    const amount = roundCurrency(parsed.data.amount);
    if (amount > remainingDue + 0.01) {
      res.status(400).json({
        error: `Collected amount cannot exceed the remaining balance of ₹${remainingDue}.`,
      });
      return;
    }

    const isFullPayment = amount >= remainingDue - 0.01;
    const defaultNote = isFullPayment
      ? 'Full payment collected on field by driver'
      : 'Partial payment collected on field by driver';

    await Payment.create({
      customerId: booking.customerId,
      bookingId: booking._id,
      amount,
      paymentMode: parsed.data.paymentMode,
      paymentDate: new Date(),
      collectedByRole: 'driver',
      collectedByName: req.authUser?.name || 'Driver',
      notes: parsed.data.notes || defaultNote,
    });

    await recalculateCustomerLedger(booking.customerId);

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .lean();

    res.status(201).json({
      message: isFullPayment
        ? 'Full payment collected and ledger updated.'
        : 'Partial payment collected. Remaining balance saved for later payment.',
      serverTime: new Date().toISOString(),
      booking: sanitizeBookingForDriver(populated as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Driver collect payment error:', err);
    res.status(500).json({ error: 'Unable to record collected payment.' });
  }
});
