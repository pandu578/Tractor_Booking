import mongoose, { Schema, type Document } from 'mongoose';
import { createHybridModel } from '../localStore.ts';

export interface IService extends Document {
  name: string;
  hourlyRate: number;
  description: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const serviceSchema = new Schema<IService>(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 80,
    },
    hourlyRate: {
      type: Number,
      required: true,
      default: 1000,
      min: 1,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 400,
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

const BaseService: mongoose.Model<IService> =
  (mongoose.models.Service as mongoose.Model<IService>) ||
  mongoose.model<IService>('Service', serviceSchema);

export const Service: mongoose.Model<IService> = createHybridModel(BaseService, {
  collection: 'services',
  defaults: () => ({
    hourlyRate: 1000,
    description: '',
    isActive: true,
  }),
  dateFields: ['createdAt', 'updatedAt'],
  uniqueChecks: [
    {
      name: 'name_1',
      check: (doc, other) => Boolean(doc.name && other.name && doc.name === other.name),
    },
  ],
});
