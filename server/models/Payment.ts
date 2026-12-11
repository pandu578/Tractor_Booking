import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { createHybridModel } from '../localStore.ts';

export type PaymentMode = 'Cash' | 'UPI';
export type PaymentCollectorRole = 'owner' | 'driver';

export interface IPayment extends Document {
  customerId: Types.ObjectId;
  bookingId: Types.ObjectId | null;
  amount: number;
  paymentMode: PaymentMode;
  paymentDate: Date;
  collectedByRole: PaymentCollectorRole;
  collectedByName: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    bookingId: {
      type: Schema.Types.ObjectId,
      ref: 'Booking',
      default: null,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    paymentMode: {
      type: String,
      enum: ['Cash', 'UPI'],
      required: true,
    },
    paymentDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    collectedByRole: {
      type: String,
      enum: ['owner', 'driver'],
      default: 'owner',
    },
    collectedByName: {
      type: String,
      default: 'Owner',
      trim: true,
      maxlength: 100,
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

const BasePayment: mongoose.Model<IPayment> =
  (mongoose.models.Payment as mongoose.Model<IPayment>) ||
  mongoose.model<IPayment>('Payment', paymentSchema);

export const Payment: mongoose.Model<IPayment> = createHybridModel(BasePayment, {
  collection: 'payments',
  defaults: () => ({
    bookingId: null,
    paymentDate: new Date(),
    collectedByRole: 'owner',
    collectedByName: 'Owner',
    notes: '',
  }),
  dateFields: ['createdAt', 'updatedAt', 'paymentDate'],
  refs: {
    customerId: 'customers',
    bookingId: 'bookings',
  },
});
