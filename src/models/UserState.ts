import { Schema, model, Document, Types } from "mongoose";

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface IModuleStackEntry {
  moduleId: Types.ObjectId;
  moduleSlug: string;
  questionId: Types.ObjectId;
  questionSlug: string;
  enteredAt: Date;
}

export interface IUserState {
  userId: Types.ObjectId;
  currentModuleId: Types.ObjectId | null;
  currentModuleSlug: string | null;
  currentQuestionId: Types.ObjectId | null;
  currentQuestionSlug: string | null;
  moduleContext: Map<string, unknown>;
  moduleStack: IModuleStackEntry[];
}

export interface IUserStateDocument extends IUserState, Document {}

// ─── Schema ─────────────────────────────────────────────────────────────────

const moduleStackEntrySchema = new Schema<IModuleStackEntry>(
  {
    moduleId: { type: Schema.Types.ObjectId, ref: "Module" },
    moduleSlug: { type: String },
    questionId: { type: Schema.Types.ObjectId, ref: "Question" },
    questionSlug: { type: String },
    enteredAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const userStateSchema = new Schema<IUserStateDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    currentModuleId: {
      type: Schema.Types.ObjectId,
      ref: "Module",
      default: null,
    },
    currentModuleSlug: { type: String, default: null },
    currentQuestionId: {
      type: Schema.Types.ObjectId,
      ref: "Question",
      default: null,
    },
    currentQuestionSlug: { type: String, default: null },
    moduleContext: {
      type: Map,
      of: Schema.Types.Mixed,
      default: {},
    },
    moduleStack: {
      type: [moduleStackEntrySchema],
      default: [],
    },
  },
  { timestamps: true, toJSON: { virtuals: true } },
);

userStateSchema.index({ userId: 1 });

export default model<IUserStateDocument>("UserState", userStateSchema);
