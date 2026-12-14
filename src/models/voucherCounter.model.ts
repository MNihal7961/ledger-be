import { type InferSchemaType, Schema, model } from "mongoose";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";

// One counter per company + branch + voucher type + financial year. `seq` is the last
// number handed out; it only moves inside the transaction that saves the voucher.
const voucherCounterSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: "Company", required: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
    type: { type: String, enum: VOUCHER_TYPE_CODES, required: true },
    financialYearId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialYear",
      required: true,
    },
    seq: { type: Number, required: true, min: 0, default: 0 },
  },
  { timestamps: true },
);

voucherCounterSchema.index(
  { companyId: 1, branchId: 1, type: 1, financialYearId: 1 },
  { unique: true },
);

export type VoucherCounter = InferSchemaType<typeof voucherCounterSchema>;

export const VoucherCounterModel = model(
  "VoucherCounter",
  voucherCounterSchema,
);
