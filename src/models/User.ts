import { Schema, model, Document } from 'mongoose';

export interface IUser {
  externalId: string;
  displayName: string;
  isActive: boolean;
}

export interface IUserDocument extends IUser, Document {}

const userSchema = new Schema<IUserDocument>(
  {
    externalId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    displayName: { type: String, default: '', trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: { virtuals: true } }
);

export default model<IUserDocument>('User', userSchema);
