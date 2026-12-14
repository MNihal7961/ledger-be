import { z } from "zod";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";
import { todayUtc } from "../utils/date.ts";
import {
  amountSchema,
  dateOnlySchema,
  objectIdSchema,
  percentSchema,
  quantitySchema,
  signedAmountSchema,
  text,
} from "./common.validator.ts";

export const voucherTypeSchema = z.enum(VOUCHER_TYPE_CODES, {
  error: `Type must be one of: ${VOUCHER_TYPE_CODES.join(", ")}`,
});

export const voucherIdParamSchema = z.object({
  voucherId: objectIdSchema("voucher"),
});

export const previewNumberQuerySchema = z.object({
  type: voucherTypeSchema,
  date: dateOnlySchema.optional().transform((date) => date ?? todayUtc()),
});

// Bodies are strict: a client can't send number, status, companyId, branchId or totals.
const common = {
  date: dateOnlySchema,
  reference: text(50).default(""),
  narration: text(500).default(""),
  post: z.boolean().default(false),
};

const lineSchema = z
  .object({
    itemId: objectIdSchema("item"),
    description: text(200).default(""),
    qty: quantitySchema,
    rate: amountSchema.optional(),
    discountPercent: percentSchema.default(0),
    taxId: objectIdSchema("tax").optional(),
  })
  .strict();

const itemVoucher = <T extends "SI" | "PI" | "CN" | "DN">(type: T) =>
  z
    .object({
      type: z.literal(type),
      ...common,
      partyId: objectIdSchema("party"),
      lines: z.array(lineSchema).min(1, "Add at least one line").max(200),
      roundOff: signedAmountSchema
        .refine(
          (value) => Math.abs(value) <= 99,
          "Round off must be between -0.99 and 0.99",
        )
        .default(0),
    })
    .strict();

const paymentVoucher = <T extends "RV" | "PV">(type: T) =>
  z
    .object({
      type: z.literal(type),
      ...common,
      partyId: objectIdSchema("party"),
      cashBankAccountId: objectIdSchema("account"),
      amount: amountSchema.refine(
        (value) => value > 0,
        "Amount must be more than 0",
      ),
    })
    .strict();

const journalEntrySchema = z
  .object({
    accountId: objectIdSchema("account"),
    partyId: objectIdSchema("party").nullable().default(null),
    description: text(200).default(""),
    debit: amountSchema.default(0),
    credit: amountSchema.default(0),
  })
  .strict()
  .refine((entry) => entry.debit > 0 !== entry.credit > 0, {
    path: ["debit"],
    message: "Enter either a debit or a credit",
  });

const journalVoucher = z
  .object({
    type: z.literal("JV"),
    ...common,
    entries: z
      .array(journalEntrySchema)
      .min(2, "A journal needs at least two rows")
      .max(200),
  })
  .strict();

export const voucherInputSchema = z.discriminatedUnion(
  "type",
  [
    itemVoucher("SI"),
    itemVoucher("PI"),
    itemVoucher("CN"),
    itemVoucher("DN"),
    paymentVoucher("RV"),
    paymentVoucher("PV"),
    journalVoucher,
  ],
  { error: `Type must be one of: ${VOUCHER_TYPE_CODES.join(", ")}` },
);

export type VoucherInput = z.infer<typeof voucherInputSchema>;
export type ItemVoucherInput = Extract<VoucherInput, { lines: unknown }>;
export type PaymentVoucherInput = Extract<VoucherInput, { amount: unknown }>;
export type JournalVoucherInput = Extract<VoucherInput, { type: "JV" }>;
