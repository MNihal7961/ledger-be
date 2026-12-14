import { type InferSchemaType, Schema, model } from "mongoose";

const financialYearSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    // Goes into voucher numbers: DXB-SI-2026-00001.
    code: { type: String, required: true, trim: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    startDate: { type: Date, required: true, immutable: true },
    endDate: { type: Date, required: true, immutable: true },
    isClosed: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

financialYearSchema.index({ companyId: 1, code: 1 }, { unique: true });
financialYearSchema.index({ companyId: 1, startDate: 1 });

export type FinancialYear = InferSchemaType<typeof financialYearSchema>;

export const FinancialYearModel = model("FinancialYear", financialYearSchema);
