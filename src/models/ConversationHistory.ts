import { Schema, model, Document, Types } from "mongoose";

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface IConversationHistory {
  userId: Types.ObjectId;
  sequence: number;
  moduleId: Types.ObjectId;
  moduleSlug: string;
  questionId: Types.ObjectId;
  questionSlug: string;
  questionText: string;
  selectedOptionKey: string;
  selectedOptionLabel: string;
  resolvedNextQuestionId: Types.ObjectId | null;
  resolvedNextModuleSlug: string | null;
  wasCheckpoint: boolean;
  wasModuleSwitch: boolean;
}

export interface IConversationHistoryDocument
  extends IConversationHistory, Document {
  createdAt: Date;
}

// ─── Schema ─────────────────────────────────────────────────────────────────

const conversationHistorySchema = new Schema<IConversationHistoryDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    sequence: { type: Number, required: true },
    moduleId: { type: Schema.Types.ObjectId, ref: "Module", required: true },
    moduleSlug: { type: String, required: true },
    questionId: {
      type: Schema.Types.ObjectId,
      ref: "Question",
      required: true,
    },
    questionSlug: { type: String, required: true },
    questionText: { type: String, required: true },
    selectedOptionKey: { type: String, required: true },
    selectedOptionLabel: { type: String, required: true },
    resolvedNextQuestionId: {
      type: Schema.Types.ObjectId,
      ref: "Question",
      default: null,
    },
    resolvedNextModuleSlug: { type: String, default: null },
    wasCheckpoint: { type: Boolean, default: false },
    wasModuleSwitch: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// Indexes for primary query patterns
conversationHistorySchema.index({ userId: 1, sequence: 1 });
conversationHistorySchema.index({ userId: 1, moduleSlug: 1, sequence: -1 });
conversationHistorySchema.index({ userId: 1, sequence: -1 });

// Enforce immutability — history records are never updated
const immutableError = (): never => {
  throw new Error("ConversationHistory records are immutable.");
};

conversationHistorySchema.pre("findOneAndUpdate", immutableError);
conversationHistorySchema.pre("updateOne", immutableError);
conversationHistorySchema.pre("updateMany", immutableError);

export default model<IConversationHistoryDocument>(
  "ConversationHistory",
  conversationHistorySchema,
);
