import type { Types } from 'mongoose';
import { Booking } from '../models/Booking.ts';
import { Customer } from '../models/Customer.ts';
import { Payment } from '../models/Payment.ts';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export async function generateBookingCode(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `VTS-${year}-`;
  const lastBooking = await Booking.findOne({ bookingCode: { $regex: `^${prefix}` } })
    .sort({ bookingCode: -1 })
    .select('bookingCode')
    .lean();

  let nextSeq = 1;
  if (lastBooking && typeof lastBooking.bookingCode === 'string') {
    const parts = lastBooking.bookingCode.split('-');
    const parsed = parseInt(parts[2] ?? '0', 10);
    if (!Number.isNaN(parsed)) {
      nextSeq = parsed + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export async function recalculateCustomerLedger(customerId: string | Types.ObjectId) {
  const completedBookings = await Booking.find({
    customerId,
    status: 'Completed',
  }).sort({ createdAt: 1 });

  const payments = await Payment.find({ customerId }).sort({ paymentDate: 1, createdAt: 1 });

  const bookingPaidMap = new Map<string, number>();
  let unallocatedPool = 0;

  for (const b of completedBookings) {
    bookingPaidMap.set(String(b._id), 0);
  }

  for (const p of payments) {
    const amt = roundCurrency(p.amount);
    if (p.bookingId && bookingPaidMap.has(String(p.bookingId))) {
      const id = String(p.bookingId);
      bookingPaidMap.set(id, roundCurrency((bookingPaidMap.get(id) ?? 0) + amt));
    } else {
      unallocatedPool = roundCurrency(unallocatedPool + amt);
    }
  }

  for (const b of completedBookings) {
    const id = String(b._id);
    const alreadyPaid = bookingPaidMap.get(id) ?? 0;
    const remaining = roundCurrency(Math.max(0, b.finalAmount - alreadyPaid));
    if (unallocatedPool > 0 && remaining > 0) {
      const allocate = roundCurrency(Math.min(unallocatedPool, remaining));
      bookingPaidMap.set(id, roundCurrency(alreadyPaid + allocate));
      unallocatedPool = roundCurrency(unallocatedPool - allocate);
    }
  }

  let totalMinutes = 0;
  let totalBilled = 0;

  for (const b of completedBookings) {
    const id = String(b._id);
    const paid = roundCurrency(Math.min(b.finalAmount, bookingPaidMap.get(id) ?? 0));
    let paymentStatus: 'Pending' | 'Partial' | 'Paid' = 'Pending';
    if (b.finalAmount <= 0 || paid >= roundCurrency(b.finalAmount) - 0.009) {
      paymentStatus = 'Paid';
    } else if (paid > 0) {
      paymentStatus = 'Partial';
    }

    if (b.paidAmount !== paid || b.paymentStatus !== paymentStatus) {
      b.paidAmount = paid;
      b.paymentStatus = paymentStatus;
      await b.save();
    }

    totalMinutes += b.finalBillableMinutes;
    totalBilled = roundCurrency(totalBilled + b.finalAmount);
  }

  const totalPaid = roundCurrency(payments.reduce((acc, p) => acc + p.amount, 0));
  const outstandingBalance = roundCurrency(Math.max(0, totalBilled - totalPaid));
  const totalHours = Math.round((totalMinutes / 60) * 100) / 100;

  const customer = await Customer.findByIdAndUpdate(
    customerId,
    {
      totalHours,
      totalBilled,
      totalPaid,
      outstandingBalance,
    },
    { returnDocument: 'after' }
  );

  return customer;
}
