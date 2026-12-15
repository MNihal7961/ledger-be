import { type InferSchemaType, Schema, model } from "mongoose";

export const ACCOUNT_GROUPS = [
  "asset",
  "liability",
  "equity",
  "income",
  "expense",
] as const;
export type AccountGroup = (typeof ACCOUNT_GROUPS)[number];

// Seeded accounts the posting rules look up by key, so renaming them is safe.
export const SYSTEM_ACCOUNT_KEYS = [
  "CASH",
  "BANK",
  "CUSTOMERS",
  "SUPPLIERS",
  "SALES",
  "SALES_RETURNS",
  "PURCHASES",
  "PURCHASE_RETURNS",
  "VAT_INPUT",
  "VAT_OUTPUT",
  "DISCOUNT_ALLOWED",
  "ROUND_OFF",
  "CAPITAL",
  "EXCHANGE_DIFFERENCE",
] as const;
export type SystemAccountKey = (typeof SYSTEM_ACCOUNT_KEYS)[number];

const accountSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    code: { type: String, required: true, trim: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    group: { type: String, enum: ACCOUNT_GROUPS, required: true },
    systemKey: {
      type: String,
      enum: [...SYSTEM_ACCOUNT_KEYS, null],
      default: null,
      immutable: true,
    },
    isCashBank: { type: Boolean, required: true, default: false },
    description: { type: String, trim: true, maxlength: 300, default: "" },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

accountSchema.index({ companyId: 1, code: 1 }, { unique: true });
accountSchema.index({ companyId: 1, name: 1 }, { unique: true });
accountSchema.index(
  { companyId: 1, systemKey: 1 },
  { unique: true, partialFilterExpression: { systemKey: { $type: "string" } } },
);

export type Account = InferSchemaType<typeof accountSchema>;

export const AccountModel = model("Account", accountSchema);
