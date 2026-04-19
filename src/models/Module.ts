import { Schema, model, Document, Types } from 'mongoose';

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface IModule {
  slug: string;
  name: string;
  description: string;
  entryQuestionId: Types.ObjectId | null;
  isActive: boolean;
}

export interface IModuleDocument extends IModule, Document {}

// ─── Schema ─────────────────────────────────────────────────────────────────

const moduleSchema = new Schema<IModuleDocument>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9-_]+$/,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    entryQuestionId: {
      type: Schema.Types.ObjectId,
      ref: 'Question',
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, toJSON: { virtuals: true } }
);

moduleSchema.index({ slug: 1 });
moduleSchema.index({ isActive: 1 });

export default model<IModuleDocument>('Module', moduleSchema);
