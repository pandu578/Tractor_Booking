import mongoose, { Schema, type Document } from 'mongoose';
import { createHybridModel } from '../localStore.ts';

export type UserRole = 'owner' | 'driver';

export interface IUser extends Document {
  name: string;
  email?: string;
  mobile?: string;
  passwordHash: string;
  recoveryKeyHash?: string | null;
  recoveryKeyUpdatedAt?: Date | null;
  passwordChangedAt?: Date | null;
  lastSyncedEnvPasswordDigest?: string | null;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    mobile: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      match: [/^\d{10}$/, 'Mobile number must be exactly 10 digits'],
    },
    passwordHash: {
      type: String,
      required: true,
    },
    recoveryKeyHash: {
      type: String,
      default: null,
    },
    recoveryKeyUpdatedAt: {
      type: Date,
      default: null,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    lastSyncedEnvPasswordDigest: {
      type: String,
      default: null,
    },
    role: {
      type: String,
      enum: ['owner', 'driver'],
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index(
  { role: 1 },
  {
    unique: true,
    partialFilterExpression: { role: 'owner' },
    name: 'unique_single_owner',
  }
);

userSchema.index(
  { role: 1, isActive: 1 },
  {
    unique: true,
    partialFilterExpression: { role: 'driver', isActive: true },
    name: 'unique_single_active_driver',
  }
);

const BaseUser: mongoose.Model<IUser> =
  (mongoose.models.User as mongoose.Model<IUser>) || mongoose.model<IUser>('User', userSchema);

export const User: mongoose.Model<IUser> = createHybridModel(BaseUser, {
  collection: 'users',
  defaults: () => ({
    recoveryKeyHash: null,
    recoveryKeyUpdatedAt: null,
    passwordChangedAt: null,
    lastSyncedEnvPasswordDigest: null,
    isActive: true,
  }),
  dateFields: ['createdAt', 'updatedAt', 'recoveryKeyUpdatedAt', 'passwordChangedAt'],
  uniqueChecks: [
    {
      name: 'unique_single_owner',
      check: (doc, other) => doc.role === 'owner' && other.role === 'owner',
    },
    {
      name: 'unique_single_active_driver',
      check: (doc, other) =>
        doc.role === 'driver' &&
        doc.isActive === true &&
        other.role === 'driver' &&
        other.isActive === true,
    },
    {
      name: 'email_1',
      check: (doc, other) => Boolean(doc.email && other.email && doc.email === other.email),
    },
    {
      name: 'mobile_1',
      check: (doc, other) => Boolean(doc.mobile && other.mobile && doc.mobile === other.mobile),
    },
  ],
});
