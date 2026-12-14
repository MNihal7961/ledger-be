import { z } from "zod";
import { VOUCHER_TYPE_CODES } from "../config/voucherTypes.ts";
import { todayUtc } from "../utils/date.ts";
import { dateOnlySchema } from "./common.validator.ts";

export const voucherTypeSchema = z.enum(VOUCHER_TYPE_CODES, {
  error: `Type must be one of: ${VOUCHER_TYPE_CODES.join(", ")}`,
});

export const previewNumberQuerySchema = z.object({
  type: voucherTypeSchema,
  date: dateOnlySchema.optional().transform((date) => date ?? todayUtc()),
});
