import mongoose, { Schema, type Document } from 'mongoose';
import { createHybridModel } from '../localStore.ts';

export interface ITractorSettings extends Document {
  key: string;
  tractorModel: string;
  isAvailable: boolean;
  availabilityNote: string;
  updatedAt: Date;
}

const tractorSettingsSchema = new Schema<ITractorSettings>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'massey-ferguson-745',
    },
    tractorModel: {
      type: String,
      required: true,
      default: 'Massey Ferguson 745',
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
    availabilityNote: {
      type: String,
      default: '',
      trim: true,
      maxlength: 250,
    },
  },
  {
    timestamps: true,
  }
);

const BaseTractorSettings: mongoose.Model<ITractorSettings> =
  (mongoose.models.TractorSettings as mongoose.Model<ITractorSettings>) ||
  mongoose.model<ITractorSettings>('TractorSettings', tractorSettingsSchema);

export const TractorSettings: mongoose.Model<ITractorSettings> = createHybridModel(
  BaseTractorSettings,
  {
    collection: 'tractorsettings',
    defaults: () => ({
      key: 'massey-ferguson-745',
      tractorModel: 'Massey Ferguson 745',
      isAvailable: true,
      availabilityNote: '',
    }),
    dateFields: ['createdAt', 'updatedAt'],
    uniqueChecks: [
      {
        name: 'key_1',
        check: (doc, other) => Boolean(doc.key && other.key && doc.key === other.key),
      },
    ],
  }
);
