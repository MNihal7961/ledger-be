import { type InferSchemaType, Schema, model } from "mongoose";

const branchSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9]{2,5}$/,
      immutable: true,
    },
    address: { type: String, trim: true, maxlength: 300, default: "" },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

branchSchema.index({ companyId: 1, code: 1 }, { unique: true });
branchSchema.index({ companyId: 1, name: 1 }, { unique: true });

export type Branch = InferSchemaType<typeof branchSchema>;

export const BranchModel = model("Branch", branchSchema);
