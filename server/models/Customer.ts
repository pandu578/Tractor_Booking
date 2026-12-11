import mongoose, { Schema, type Document } from 'mongoose';
import { createHybridModel } from '../localStore.ts';

export interface ICustomer extends Document {
  name: string;
  mobile: string;
  village: string;
  totalHours: number;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new Schema<ICustomer>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    mobile: {
      type: String,
      required: true,
      trim: true,
      unique: true,
      match: [/^\d{10}$/, 'Mobile number must be exactly 10 digits'],
    },
    village: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    totalHours: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalBilled: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalPaid: {
      type: Number,
      default: 0,
      min: 0,
    },
    outstandingBalance: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

customerSchema.index({ name: 1 });

const BaseCustomer: mongoose.Model<ICustomer> =
  (mongoose.models.Customer as mongoose.Model<ICustomer>) ||
  mongoose.model<ICustomer>('Customer', customerSchema);

export const Customer: mongoose.Model<ICustomer> = createHybridModel(BaseCustomer, {
  collection: 'customers',
  defaults: () => ({
    totalHours: 0,
    totalBilled: 0,
    totalPaid: 0,
    outstandingBalance: 0,
  }),
  dateFields: ['createdAt', 'updatedAt'],
  uniqueChecks: [
    {
      name: 'mobile_1',
      check: (doc, other) => Boolean(doc.mobile && other.mobile && doc.mobile === other.mobile),
    },
  ],
});
