import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { createHybridModel } from '../localStore.ts';

export type BookingSource = 'ONLINE' | 'FIELD';
export type BookingStatus = 'Pending' | 'Approved' | 'In Progress' | 'Completed' | 'Cancelled';
export type PaymentStatus = 'Pending' | 'Partial' | 'Paid';

export interface IBooking extends Document {
  bookingCode: string;
  customerId: Types.ObjectId;
  serviceId: Types.ObjectId;
  serviceName: string;
  hourlyRateSnapshot: number;
  source: BookingSource;
  bookingDate: string;
  preferredTime: string;
  status: BookingStatus;
  assignedDriverId: Types.ObjectId | null;
  workStartTime: Date | null;
  workEndTime: Date | null;
  stopwatchStartTime: Date | null;
  accumulatedSeconds: number;
  isTimerRunning: boolean;
  timerStopped: boolean;
  actualDurationSeconds: number;
  finalBillableMinutes: number;
  finalAmount: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const bookingSchema = new Schema<IBooking>(
  {
    bookingCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    serviceName: {
      type: String,
      required: true,
      trim: true,
    },
    hourlyRateSnapshot: {
      type: Number,
      required: true,
      min: 1,
    },
    source: {
      type: String,
      enum: ['ONLINE', 'FIELD'],
      required: true,
    },
    bookingDate: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Booking date must be in YYYY-MM-DD format'],
    },
    preferredTime: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'In Progress', 'Completed', 'Cancelled'],
      default: 'Pending',
      index: true,
    },
    assignedDriverId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    workStartTime: {
      type: Date,
      default: null,
    },
    workEndTime: {
      type: Date,
      default: null,
    },
    stopwatchStartTime: {
      type: Date,
      default: null,
    },
    accumulatedSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    isTimerRunning: {
      type: Boolean,
      default: false,
    },
    timerStopped: {
      type: Boolean,
      default: false,
    },
    actualDurationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    finalBillableMinutes: {
      type: Number,
      default: 0,
      min: 0,
    },
    finalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentStatus: {
      type: String,
      enum: ['Pending', 'Partial', 'Paid'],
      default: 'Pending',
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
  },
  {
    timestamps: true,
  }
);

bookingSchema.index({ bookingDate: 1, status: 1 });

const BaseBooking: mongoose.Model<IBooking> =
  (mongoose.models.Booking as mongoose.Model<IBooking>) ||
  mongoose.model<IBooking>('Booking', bookingSchema);

export const Booking: mongoose.Model<IBooking> = createHybridModel(BaseBooking, {
  collection: 'bookings',
  defaults: () => ({
    preferredTime: '',
    status: 'Pending',
    assignedDriverId: null,
    workStartTime: null,
    workEndTime: null,
    stopwatchStartTime: null,
    accumulatedSeconds: 0,
    isTimerRunning: false,
    timerStopped: false,
    actualDurationSeconds: 0,
    finalBillableMinutes: 0,
    finalAmount: 0,
    paidAmount: 0,
    paymentStatus: 'Pending',
    notes: '',
  }),
  dateFields: ['createdAt', 'updatedAt', 'workStartTime', 'workEndTime', 'stopwatchStartTime'],
  refs: {
    customerId: 'customers',
    serviceId: 'services',
    assignedDriverId: 'users',
  },
  uniqueChecks: [
    {
      name: 'bookingCode_1',
      check: (doc, other) =>
        Boolean(doc.bookingCode && other.bookingCode && doc.bookingCode === other.bookingCode),
    },
  ],
});
