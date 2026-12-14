import { z } from "zod";
import { dateOnlySchema, paginationSchema } from "./common.validator.ts";

export const ledgerQuerySchema = paginationSchema
  .extend({
    from: dateOnlySchema.optional(),
    to: dateOnlySchema.optional(),
    format: z
      .enum(["json", "csv"], { error: "Format must be json or csv" })
      .default("json"),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ["to"],
    message: "To date must be on or after the from date",
  });

export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;
