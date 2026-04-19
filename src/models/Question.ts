import { Schema, model, Document, Types } from 'mongoose';

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface IOption {
  key: string;
  label: string;
  nextQuestionId: Types.ObjectId | null;
  nextModuleSlug: string | null;
}

export interface IQuestion {
  moduleId: Types.ObjectId;
  slug: string;
  text: string;
  options: IOption[];
  isCheckpoint: boolean;
  isActive: boolean;
}

export interface IQuestionDocument extends IQuestion, Document {}

// ─── Schema ─────────────────────────────────────────────────────────────────

const optionSchema = new Schema<IOption>(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    nextQuestionId: { type: Schema.Types.ObjectId, ref: 'Question', default: null },
    nextModuleSlug: { type: String, default: null, lowercase: true },
  },
  { _id: false }
);

const questionSchema = new Schema<IQuestionDocument>(
  {
    moduleId: {
      type: Schema.Types.ObjectId,
      ref: 'Module',
      required: true,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9-_]+$/,
    },
    text: { type: String, required: true, trim: true },
    options: {
      type: [optionSchema],
      validate: {
        validator: (opts: IOption[]) => opts.length >= 1,
        message: 'A question must have at least one option.',
      },
    },
    isCheckpoint: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: { virtuals: true } }
);

// Compound index: slug must be unique within a module
questionSchema.index({ moduleId: 1, slug: 1 }, { unique: true });
questionSchema.index({ moduleId: 1, isActive: 1 });

// Guard: an option cannot have both nextQuestionId and nextModuleSlug
questionSchema.pre('save', function (next) {
  for (const opt of this.options) {
    if (opt.nextQuestionId && opt.nextModuleSlug) {
      return next(
        new Error(`Option "${opt.key}" cannot have both nextQuestionId and nextModuleSlug.`)
      );
    }
  }
  next();
});

export default model<IQuestionDocument>('Question', questionSchema);
