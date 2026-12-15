import { type InferSchemaType, Schema, model } from "mongoose";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";

// One debit or credit row of a posted voucher, in minor units. Written only by
// ledger.service, in the same transaction as the voucher; there is no API to edit rows.
const ledgerEntrySchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: "Company", required: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
    financialYearId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialYear",
      required: true,
    },
    voucherId: { type: Schema.Types.ObjectId, ref: "Voucher", required: true },
    voucherNumber: { type: String, required: true },
    voucherType: { type: String, enum: VOUCHER_TYPE_CODES, required: true },
    date: { type: Date, required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    partyId: { type: Schema.Types.ObjectId, ref: "Party", default: null },
    debit: { type: Number, required: true, min: 0 },
    credit: { type: Number, required: true, min: 0 },
    narration: { type: String, default: "" },
    currency: { type: String, default: null },
    foreignDebit: { type: Number, required: true, default: 0, min: 0 },
    foreignCredit: { type: Number, required: true, default: 0, min: 0 },
    isReversal: { type: Boolean, required: true, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ledgerEntrySchema.index({ voucherId: 1 });
ledgerEntrySchema.index({ branchId: 1, accountId: 1, date: 1, _id: 1 });
ledgerEntrySchema.index({ branchId: 1, partyId: 1, date: 1, _id: 1 });
ledgerEntrySchema.index({ companyId: 1, accountId: 1, date: 1 });
ledgerEntrySchema.index({ branchId: 1, date: 1, voucherNumber: 1 });
ledgerEntrySchema.index({ companyId: 1, date: 1, voucherNumber: 1 });
ledgerEntrySchema.index({ companyId: 1, partyId: 1, accountId: 1 });

export type LedgerEntry = InferSchemaType<typeof ledgerEntrySchema>;

export const LedgerEntryModel = model("LedgerEntry", ledgerEntrySchema);
