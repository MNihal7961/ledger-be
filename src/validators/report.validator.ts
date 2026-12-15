import { z } from "zod";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";
import { todayUtc } from "../utils/date.ts";
import { csvOf, dateOnlySchema, paginationSchema } from "./common.validator.ts";

const voucherTypeSchema = z.enum(VOUCHER_TYPE_CODES, {
  error: `Type must be one of: ${VOUCHER_TYPE_CODES.join(", ")}`,
});

export const REPORT_SCOPES = ["branch", "company"] as const;
export type ReportScopeKind = (typeof REPORT_SCOPES)[number];

const common = {
  scope: z
    .enum(REPORT_SCOPES, { error: "Scope must be branch or company" })
    .default("branch"),
  format: z
    .enum(["json", "csv"], { error: "Format must be json or csv" })
    .default("json"),
};

const toDate = dateOnlySchema
  .optional()
  .transform((date) => date ?? todayUtc());

const fromBeforeTo = {
  check: (q: { from?: Date | undefined; to: Date }) =>
    !q.from || q.from <= q.to,
  rule: { path: ["to"], message: "To date must be on or after the from date" },
};

export const trialBalanceQuerySchema = z
  .object({ ...common, from: dateOnlySchema.optional(), to: toDate })
  .refine(fromBeforeTo.check, fromBeforeTo.rule);

export const periodReportQuerySchema = z
  .object({ ...common, from: dateOnlySchema.optional(), to: toDate })
  .refine(fromBeforeTo.check, fromBeforeTo.rule);

export const balanceSheetQuerySchema = z.object({ ...common, asOf: toDate });

export const dayBookQuerySchema = paginationSchema
  .extend({
    ...common,
    from: dateOnlySchema.optional(),
    to: toDate,
    type: csvOf(voucherTypeSchema).optional(),
  })
  .refine(fromBeforeTo.check, fromBeforeTo.rule);

export const ageingQuerySchema = z.object({
  ...common,
  partyType: z
    .enum(["customer", "supplier"], {
      error: "Party type must be customer or supplier",
    })
    .default("customer"),
  asOf: toDate,
});

export const dashboardQuerySchema = z.object({
  scope: common.scope,
  asOf: toDate,
});

export type TrialBalanceQuery = z.infer<typeof trialBalanceQuerySchema>;
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export type PeriodReportQuery = z.infer<typeof periodReportQuerySchema>;
export type BalanceSheetQuery = z.infer<typeof balanceSheetQuerySchema>;
export type DayBookQuery = z.infer<typeof dayBookQuerySchema>;
export type AgeingQuery = z.infer<typeof ageingQuerySchema>;
