import { z } from "zod";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";
import { VOUCHER_STATUSES } from "../models/voucher.model.ts";
import { todayUtc } from "../utils/date.ts";
import {
  amountSchema,
  dateOnlySchema,
  objectIdSchema,
  paginationSchema,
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
  version: z.number().int().min(1).optional(),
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

const allocationSchema = z
  .object({
    invoiceId: objectIdSchema("invoice"),
    amount: amountSchema.refine(
      (value) => value > 0,
      "Amount must be more than 0",
    ),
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
      allocations: z
        .array(allocationSchema)
        .max(100)
        .refine(
          (list) =>
            new Set(list.map((a) => a.invoiceId.toLowerCase())).size ===
            list.length,
          "List each invoice once",
        )
        .default([]),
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

const csvOf = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .trim()
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1));

export const PAYMENT_STATUSES = ["unpaid", "partly_paid", "paid"] as const;

export const listVouchersQuerySchema = paginationSchema
  .extend({
    type: csvOf(voucherTypeSchema).optional(),
    status: csvOf(
      z.enum(VOUCHER_STATUSES, {
        error: `Status must be one of: ${VOUCHER_STATUSES.join(", ")}`,
      }),
    ).optional(),
    paymentStatus: z
      .enum(PAYMENT_STATUSES, {
        error: `Payment status must be one of: ${PAYMENT_STATUSES.join(", ")}`,
      })
      .optional(),
    partyId: objectIdSchema("party").optional(),
    createdBy: objectIdSchema("user").optional(),
    dateFrom: dateOnlySchema.optional(),
    dateTo: dateOnlySchema.optional(),
    amountMin: amountSchema.optional(),
    amountMax: amountSchema.optional(),
    search: text(100).optional(),
    sortBy: z.enum(["date", "number", "total", "createdAt"]).default("date"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine((q) => !q.dateFrom || !q.dateTo || q.dateFrom <= q.dateTo, {
    path: ["dateTo"],
    message: "To date must be on or after the from date",
  })
  .refine(
    (q) =>
      q.amountMin === undefined ||
      q.amountMax === undefined ||
      q.amountMin <= q.amountMax,
    {
      path: ["amountMax"],
      message: "Maximum must be at least the minimum",
    },
  );

export const cancelVoucherSchema = z
  .object({
    reason: z
      .string({ error: "Reason is required" })
      .trim()
      .min(3, "Enter a reason of at least 3 characters")
      .max(500),
    version: z.number().int().min(1).optional(),
  })
  .strict();

export const copyVoucherSchema = z
  .object({
    date: dateOnlySchema.optional().transform((date) => date ?? todayUtc()),
  })
  .strict();

export const bulkPostSchema = z
  .object({
    voucherIds: z
      .array(objectIdSchema("voucher"))
      .min(1, "Choose at least one voucher")
      .max(50, "Post at most 50 vouchers at a time")
      .refine(
        (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
        "List each voucher once",
      ),
  })
  .strict();

export type ListVouchersQuery = z.infer<typeof listVouchersQuerySchema>;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const postVoucherSchema = z
  .object({ version: z.number().int().min(1).optional() })
  .strict();
