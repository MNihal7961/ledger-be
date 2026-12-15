import { type InferSchemaType, Schema, model } from "mongoose";

const companySchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 100,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9]{2,10}$/,
      immutable: true,
    },
    baseCurrency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
      default: "AED",
      immutable: true,
    },
    trn: { type: String, trim: true, maxlength: 30, default: "" },
    address: { type: String, trim: true, maxlength: 300, default: "" },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: "",
    },
    isActive: { type: Boolean, required: true, default: true },
    // Vouchers dated on or before this date can't be posted or edited.
    lockDate: { type: Date, default: null },
    makerChecker: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

export type Company = InferSchemaType<typeof companySchema>;

export const CompanyModel = model("Company", companySchema);
