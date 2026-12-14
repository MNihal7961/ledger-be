import { z } from "zod";
import { dateOnlySchema, objectIdSchema, text } from "./common.validator.ts";

const MAX_YEAR_DAYS = 548;

export const financialYearIdParamSchema = z.object({
  financialYearId: objectIdSchema("financial year"),
});

export const createFinancialYearSchema = z
  .object({
    code: z
      .string({ error: "Code is required" })
      .trim()
      .toUpperCase()
      .regex(
        /^[0-9A-Z][0-9A-Z-]{1,8}$/,
        "Code must be 2–9 letters, digits or dashes, e.g. 2026",
      ),
    name: text(50).optional(),
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
  })
  .superRefine((data, ctx) => {
    if (data.endDate <= data.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "End date must be after the start date",
      });
    } else if (
      (data.endDate.getTime() - data.startDate.getTime()) / 86_400_000 >=
      MAX_YEAR_DAYS
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "A financial year can't be longer than 18 months",
      });
    }
  });

export const updateFinancialYearSchema = z
  .object({
    name: text(50).min(1, "Name is required").optional(),
    isClosed: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export const setLockDateSchema = z.object({
  lockDate: dateOnlySchema.nullable(),
});

export const checkDateQuerySchema = z.object({ date: dateOnlySchema });

export type CreateFinancialYearInput = z.infer<
  typeof createFinancialYearSchema
>;
export type UpdateFinancialYearInput = z.infer<
  typeof updateFinancialYearSchema
>;
