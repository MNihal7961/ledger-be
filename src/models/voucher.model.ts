import { type InferSchemaType, Schema, model } from "mongoose";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";
import { RATE_SCALE } from "../utils/money.ts";

export const VOUCHER_STATUSES = ["draft", "posted", "cancelled"] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

const objectId = { type: Schema.Types.ObjectId, default: null };

// All amounts are integer minor units (fils). Master names, codes and tax rates are copied
// onto the line so the voucher still reads the same if a master changes later.
const lineSchema = new Schema(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    itemCode: { type: String, required: true },
    itemName: { type: String, required: true },
    description: { type: String, default: "" },
    qty: { type: Number, required: true },
    rate: { type: Number, required: true },
    discountPercent: { type: Number, required: true, default: 0 },
    taxId: { type: Schema.Types.ObjectId, ref: "Tax", required: true },
    taxCode: { type: String, required: true },
    taxRate: { type: Number, required: true },
    amount: { type: Number, required: true },
    discount: { type: Number, required: true },
    net: { type: Number, required: true },
    vat: { type: Number, required: true },
    total: { type: Number, required: true },
    baseNet: { type: Number, required: true, default: 0 },
    baseVat: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const entrySchema = new Schema(
  {
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    partyId: { ...objectId, ref: "Party" },
    description: { type: String, default: "" },
    debit: { type: Number, required: true, min: 0 },
    credit: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const allocationSchema = new Schema(
  {
    invoiceId: { type: Schema.Types.ObjectId, ref: "Voucher", required: true },
    invoiceNumber: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    exchangeRate: { type: Number, required: true, default: RATE_SCALE },
  },
  { _id: false },
);

const totalsSchema = new Schema(
  {
    amount: { type: Number, required: true, default: 0 },
    discount: { type: Number, required: true, default: 0 },
    net: { type: Number, required: true, default: 0 },
    vat: { type: Number, required: true, default: 0 },
    roundOff: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const voucherSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
      immutable: true,
    },
    type: {
      type: String,
      enum: VOUCHER_TYPE_CODES,
      required: true,
      immutable: true,
    },
    // Assigned by the server when posted; null for drafts.
    number: { type: String, default: null },
    status: {
      type: String,
      enum: VOUCHER_STATUSES,
      required: true,
      default: "draft",
    },
    date: { type: Date, required: true },
    financialYearId: { ...objectId, ref: "FinancialYear" },
    partyId: { ...objectId, ref: "Party" },
    cashBankAccountId: { ...objectId, ref: "Account" },
    reference: { type: String, trim: true, maxlength: 50, default: "" },
    narration: { type: String, trim: true, maxlength: 500, default: "" },
    lines: { type: [lineSchema], default: [] },
    entries: { type: [entrySchema], default: [] },
    totals: { type: totalsSchema, required: true },
    currency: { type: String, default: null },
    exchangeRate: { type: Number, required: true, default: RATE_SCALE },
    baseTotals: { type: totalsSchema, default: null },
    exchangeDifference: { type: Number, required: true, default: 0 },
    allocations: { type: [allocationSchema], default: [] },
    settledAmount: { type: Number, required: true, default: 0, min: 0 },
    version: { type: Number, required: true, default: 1 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    postedBy: { ...objectId, ref: "User" },
    postedAt: { type: Date, default: null },
    cancelledBy: { ...objectId, ref: "User" },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);

voucherSchema.index(
  { companyId: 1, branchId: 1, number: 1 },
  { unique: true, partialFilterExpression: { number: { $type: "string" } } },
);
voucherSchema.index({ branchId: 1, date: -1, _id: -1 });
voucherSchema.index({ branchId: 1, type: 1, status: 1, date: -1 });
voucherSchema.index({ companyId: 1, partyId: 1, date: -1 });
voucherSchema.index({ "allocations.invoiceId": 1 });

export type Voucher = InferSchemaType<typeof voucherSchema>;

export const VoucherModel = model("Voucher", voucherSchema);
