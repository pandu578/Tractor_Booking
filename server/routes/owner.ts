import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  hashDigest,
  requireAuth,
  requireRole,
  setAuthCookie,
  signAuthToken,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { normalizeRecoveryKey } from './auth.ts';
import { Booking } from '../models/Booking.ts';
import { Customer } from '../models/Customer.ts';
import { Service } from '../models/Service.ts';
import { TractorSettings } from '../models/TractorSettings.ts';
import { Payment } from '../models/Payment.ts';
import { User } from '../models/User.ts';
import { recalculateCustomerLedger, roundCurrency } from '../utils/ledger.ts';

export const ownerRouter = Router();

ownerRouter.use(requireAuth, requireRole('owner'));

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const updateBookingStatusSchema = z.object({
  status: z.enum(['Approved', 'Cancelled']),
});

const updateServiceSchema = z.object({
  hourlyRate: z.number().min(1, 'Hourly rate must be at least ₹1').max(100000),
  description: z.string().trim().max(400).optional(),
  isActive: z.boolean().optional(),
});

const updateTractorSettingsSchema = z.object({
  isAvailable: z.boolean(),
  availabilityNote: z.string().trim().max(250).optional().default(''),
});

const createDriverSchema = z.object({
  name: z.string().trim().min(2, 'Driver name must be at least 2 characters').max(100),
  mobile: z.string().trim().regex(/^\d{10}$/, 'Driver mobile must be 10 digits'),
  password: z.string().min(6, 'Driver password must be at least 6 characters').max(128),
});

const updateDriverSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  mobile: z.string().trim().regex(/^\d{10}$/, 'Mobile must be 10 digits').optional(),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128)
    .optional()
    .or(z.literal('')),
  isActive: z.boolean().optional(),
});

const recordPaymentSchema = z.object({
  customerId: z.string().trim().refine((id) => mongoose.Types.ObjectId.isValid(id), {
    message: 'Invalid customer ID',
  }),
  bookingId: z
    .string()
    .trim()
    .refine((id) => mongoose.Types.ObjectId.isValid(id), { message: 'Invalid booking ID' })
    .optional()
    .nullable()
    .or(z.literal('')),
  amount: z.number().positive('Payment amount must be greater than ₹0').max(10000000),
  paymentMode: z.enum(['Cash', 'UPI']),
  paymentDate: z.string().trim().optional(),
  notes: z.string().trim().max(300).optional().default(''),
});

ownerRouter.get('/overview', async (_req: AuthenticatedRequest, res) => {
  try {
    const [
      totalBookings,
      pendingBookings,
      activeJobs,
      completedBookings,
      totalCustomers,
      completedStats,
      paymentStats,
      driverPaymentStats,
      services,
      tractorSettings,
      driver,
      owner,
    ] = await Promise.all([
      Booking.countDocuments(),
      Booking.countDocuments({ status: 'Pending' }),
      Booking.countDocuments({ status: { $in: ['Approved', 'In Progress'] } }),
      Booking.countDocuments({ status: 'Completed' }),
      Customer.countDocuments(),
      Booking.aggregate([
        { $match: { status: 'Completed' } },
        { $group: { _id: null, totalRevenue: { $sum: '$finalAmount' } } },
      ]),
      Payment.aggregate([
        { $group: { _id: null, totalPaid: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { collectedByRole: 'driver' } },
        { $group: { _id: null, driverCollectedTotal: { $sum: '$amount' } } },
      ]),
      Service.find().sort({ name: 1 }).lean(),
      TractorSettings.findOne({ key: 'massey-ferguson-745' }).lean(),
      User.findOne({ role: 'driver' }).select('_id name mobile isActive createdAt updatedAt').lean(),
      User.findOne({ role: 'owner' })
        .select('name email recoveryKeyHash recoveryKeyUpdatedAt passwordChangedAt')
        .lean(),
    ]);

    const totalRevenue = roundCurrency(completedStats[0]?.totalRevenue ?? 0);
    const totalPaid = roundCurrency(paymentStats[0]?.totalPaid ?? 0);
    const driverCollectedTotal = roundCurrency(driverPaymentStats[0]?.driverCollectedTotal ?? 0);
    const totalPendingBalance = roundCurrency(Math.max(0, totalRevenue - totalPaid));

    res.json({
      kpis: {
        totalBookings,
        pendingBookings,
        activeJobs,
        completedBookings,
        totalCustomers,
        totalRevenue,
        totalPaid,
        driverCollectedTotal,
        totalPendingBalance,
      },
      services,
      tractorSettings,
      driver,
      ownerSecurity: owner
        ? {
            name: owner.name,
            email: owner.email ?? '',
            hasRecoveryKey: Boolean(owner.recoveryKeyHash),
            recoveryKeyUpdatedAt: owner.recoveryKeyUpdatedAt ?? null,
            passwordChangedAt: owner.passwordChangedAt ?? null,
          }
        : null,
    });
  } catch (err) {
    console.error('Owner overview error:', err);
    res.status(500).json({ error: 'Unable to load dashboard overview.' });
  }
});

ownerRouter.get('/bookings', async (req, res) => {
  try {
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const sourceParam = typeof req.query.source === 'string' ? req.query.source.trim() : '';

    const query: Record<string, unknown> = {};
    if (
      statusParam &&
      ['Pending', 'Approved', 'In Progress', 'Completed', 'Cancelled'].includes(statusParam)
    ) {
      query.status = statusParam;
    }
    if (sourceParam && ['ONLINE', 'FIELD'].includes(sourceParam)) {
      query.source = sourceParam;
    }

    const bookings = await Booking.find(query)
      .populate('customerId', 'name mobile village totalBilled totalPaid outstandingBalance')
      .populate('assignedDriverId', 'name mobile')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    res.json({
      serverTime: new Date().toISOString(),
      bookings,
    });
  } catch (err) {
    console.error('Owner bookings error:', err);
    res.status(500).json({ error: 'Unable to load bookings.' });
  }
});

ownerRouter.patch('/bookings/:id/status', async (req, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const parsed = updateBookingStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Status must be Approved or Cancelled.' });
      return;
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (booking.status === 'Completed') {
      res.status(400).json({ error: 'Completed bookings cannot be modified.' });
      return;
    }

    if (parsed.data.status === 'Approved') {
      const activeDriver = await User.findOne({ role: 'driver', isActive: true })
        .select('_id')
        .lean();
      booking.status = 'Approved';
      if (activeDriver) {
        booking.assignedDriverId = activeDriver._id;
      }
    } else {
      if (booking.isTimerRunning) {
        res.status(400).json({ error: 'Cannot cancel a booking while its stopwatch is running.' });
        return;
      }
      booking.status = 'Cancelled';
    }

    await booking.save();

    const populated = await Booking.findById(booking._id)
      .populate('customerId', 'name mobile village')
      .populate('assignedDriverId', 'name mobile')
      .lean();

    res.json({ booking: populated });
  } catch (err) {
    console.error('Update booking status error:', err);
    res.status(500).json({ error: 'Unable to update booking status.' });
  }
});

ownerRouter.patch('/services/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid service ID.' });
      return;
    }

    const parsed = updateServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid service update.' });
      return;
    }

    const updateFields: Record<string, unknown> = {
      hourlyRate: roundCurrency(parsed.data.hourlyRate),
    };
    if (typeof parsed.data.description === 'string') {
      updateFields.description = parsed.data.description;
    }
    if (typeof parsed.data.isActive === 'boolean') {
      updateFields.isActive = parsed.data.isActive;
    }

    const service = await Service.findByIdAndUpdate(id, updateFields, {
      returnDocument: 'after',
    }).lean();
    if (!service) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }

    res.json({ service });
  } catch (err) {
    console.error('Update service error:', err);
    res.status(500).json({ error: 'Unable to update service rate.' });
  }
});

ownerRouter.patch('/tractor-settings', async (req, res) => {
  try {
    const parsed = updateTractorSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid availability settings.' });
      return;
    }

    const settings = await TractorSettings.findOneAndUpdate(
      { key: 'massey-ferguson-745' },
      {
        isAvailable: parsed.data.isAvailable,
        availabilityNote: parsed.data.availabilityNote,
      },
      { returnDocument: 'after', upsert: true }
    ).lean();

    res.json({ tractorSettings: settings });
  } catch (err) {
    console.error('Update tractor settings error:', err);
    res.status(500).json({ error: 'Unable to update tractor availability.' });
  }
});

ownerRouter.get('/driver', async (_req, res) => {
  try {
    const driver = await User.findOne({ role: 'driver' })
      .select('_id name mobile isActive createdAt updatedAt')
      .lean();
    res.json({ driver });
  } catch (err) {
    console.error('Get driver error:', err);
    res.status(500).json({ error: 'Unable to fetch driver account.' });
  }
});

ownerRouter.post('/driver', async (req, res) => {
  try {
    const existingDriver = await User.findOne({ role: 'driver' }).select('_id').lean();
    if (existingDriver) {
      res.status(409).json({
        error:
          'Only ONE driver account is permitted for the single Massey Ferguson 745 tractor. Update or reset the existing driver instead.',
      });
      return;
    }

    const parsed = createDriverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid driver details.' });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const driver = await User.create({
      name: parsed.data.name,
      mobile: parsed.data.mobile,
      passwordHash,
      role: 'driver',
      isActive: true,
    });

    res.status(201).json({
      driver: {
        _id: driver._id,
        name: driver.name,
        mobile: driver.mobile,
        isActive: driver.isActive,
        createdAt: driver.createdAt,
      },
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      res.status(409).json({ error: 'Driver mobile number or active driver slot is already taken.' });
      return;
    }
    console.error('Create driver error:', err);
    res.status(500).json({ error: 'Unable to create driver account.' });
  }
});

ownerRouter.patch('/driver', async (req, res) => {
  try {
    const driver = await User.findOne({ role: 'driver' });
    if (!driver) {
      res.status(404).json({ error: 'No driver account exists yet. Create the driver account first.' });
      return;
    }

    const parsed = updateDriverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid driver update.' });
      return;
    }

    if (parsed.data.name) driver.name = parsed.data.name;
    if (parsed.data.mobile) driver.mobile = parsed.data.mobile;
    if (typeof parsed.data.isActive === 'boolean') driver.isActive = parsed.data.isActive;
    if (parsed.data.password && parsed.data.password.length >= 6) {
      driver.passwordHash = await bcrypt.hash(parsed.data.password, 12);
    }

    await driver.save();

    res.json({
      driver: {
        _id: driver._id,
        name: driver.name,
        mobile: driver.mobile,
        isActive: driver.isActive,
        updatedAt: driver.updatedAt,
      },
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      res.status(409).json({ error: 'Mobile number is already in use.' });
      return;
    }
    console.error('Update driver error:', err);
    res.status(500).json({ error: 'Unable to update driver credentials.' });
  }
});

ownerRouter.get('/customers', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const query: Record<string, unknown> = {};

    if (search) {
      const safeRegex = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ name: safeRegex }, { mobile: safeRegex }, { village: safeRegex }];
    }

    const customers = await Customer.find(query)
      .sort({ outstandingBalance: -1, updatedAt: -1 })
      .limit(200)
      .lean();

    res.json({ customers });
  } catch (err) {
    console.error('List customers error:', err);
    res.status(500).json({ error: 'Unable to load customers.' });
  }
});

ownerRouter.get('/customers/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }

    const customer = await Customer.findById(id).lean();
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }

    const [bookings, payments] = await Promise.all([
      Booking.find({ customerId: customer._id }).sort({ createdAt: -1 }).lean(),
      Payment.find({ customerId: customer._id })
        .populate('bookingId', 'bookingCode serviceName bookingDate')
        .sort({ paymentDate: -1, createdAt: -1 })
        .lean(),
    ]);

    res.json({
      customer,
      bookings,
      payments,
    });
  } catch (err) {
    console.error('Get customer detail error:', err);
    res.status(500).json({ error: 'Unable to load customer profile.' });
  }
});

ownerRouter.post('/payments', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = recordPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payment details.' });
      return;
    }

    const { customerId, bookingId, amount, paymentMode, paymentDate, notes } = parsed.data;
    const customer = await Customer.findById(customerId);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }

    let resolvedBookingId: mongoose.Types.ObjectId | null = null;
    if (bookingId) {
      const booking = await Booking.findOne({ _id: bookingId, customerId: customer._id });
      if (!booking) {
        res.status(404).json({ error: 'Selected booking does not belong to this customer.' });
        return;
      }
      if (booking.status !== 'Completed') {
        res.status(400).json({ error: 'Payments can only be linked to Completed bookings.' });
        return;
      }
      resolvedBookingId = booking._id as mongoose.Types.ObjectId;
    }

    const parsedDate = paymentDate ? new Date(paymentDate) : new Date();
    const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    const payment = await Payment.create({
      customerId: customer._id,
      bookingId: resolvedBookingId,
      amount: roundCurrency(amount),
      paymentMode,
      paymentDate: safeDate,
      collectedByRole: 'owner',
      collectedByName: req.authUser?.name || 'Owner',
      notes,
    });

    const updatedCustomer = await recalculateCustomerLedger(customer._id);
    const updatedBookings = await Booking.find({ customerId: customer._id })
      .sort({ createdAt: -1 })
      .lean();
    const payments = await Payment.find({ customerId: customer._id })
      .populate('bookingId', 'bookingCode serviceName bookingDate')
      .sort({ paymentDate: -1, createdAt: -1 })
      .lean();

    res.status(201).json({
      message: 'Payment recorded successfully.',
      payment,
      customer: updatedCustomer,
      bookings: updatedBookings,
      payments,
    });
  } catch (err) {
    console.error('Record payment error:', err);
    res.status(500).json({ error: 'Unable to record payment.' });
  }
});

const changeOwnerPasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const generateRecoveryKeySchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current Owner password to confirm'),
});

function generateFormattedRecoveryKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `VTS-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

ownerRouter.post('/security/change-password', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = changeOwnerPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password details.' });
      return;
    }

    const owner = await User.findById(req.authUser?.id);
    if (!owner || owner.role !== 'owner') {
      res.status(404).json({ error: 'Owner account not found.' });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.currentPassword, owner.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const envOwnerPassword = process.env.OWNER_PASSWORD?.trim();
    owner.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    owner.passwordChangedAt = new Date();
    if (envOwnerPassword) {
      owner.lastSyncedEnvPasswordDigest = hashDigest(envOwnerPassword);
    }
    await owner.save();

    const freshToken = signAuthToken(owner);
    setAuthCookie(req, res, freshToken);
    res.json({
      message: 'Owner password updated successfully.',
      token: freshToken,
      user: {
        id: String(owner._id),
        name: owner.name,
        email: owner.email,
        role: owner.role,
      },
    });
  } catch (err) {
    console.error('Change owner password error:', err);
    res.status(500).json({ error: 'Unable to update Owner password.' });
  }
});

ownerRouter.post('/security/recovery-key', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = generateRecoveryKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Password confirmation required.' });
      return;
    }

    const owner = await User.findById(req.authUser?.id);
    if (!owner || owner.role !== 'owner') {
      res.status(404).json({ error: 'Owner account not found.' });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.currentPassword, owner.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const formattedKey = generateFormattedRecoveryKey();
    owner.recoveryKeyHash = await bcrypt.hash(normalizeRecoveryKey(formattedKey), 12);
    owner.recoveryKeyUpdatedAt = new Date();
    await owner.save();

    res.status(201).json({
      message: 'New Owner Recovery Key generated. Save it securely — it will only be shown once.',
      recoveryKey: formattedKey,
      recoveryKeyUpdatedAt: owner.recoveryKeyUpdatedAt,
    });
  } catch (err) {
    console.error('Generate recovery key error:', err);
    res.status(500).json({ error: 'Unable to generate recovery key.' });
  }
});
