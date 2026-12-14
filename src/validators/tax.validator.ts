import { z } from "zod";
import {
  booleanQuery,
  masterCodeSchema,
  objectIdSchema,
  percentSchema,
  text,
} from "./common.validator.ts";

const nameSchema = text(100).min(2, "Name must be at least 2 characters");

export const taxIdParamSchema = z.object({ taxId: objectIdSchema("tax") });

export const listTaxesQuerySchema = z.object({
  isActive: booleanQuery.optional(),
});

export const createTaxSchema = z.object({
  code: masterCodeSchema(20),
  name: nameSchema,
  rate: percentSchema,
});

export const updateTaxSchema = z
  .object({
    name: nameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export type ListTaxesQuery = z.infer<typeof listTaxesQuerySchema>;
export type CreateTaxInput = z.infer<typeof createTaxSchema>;
export type UpdateTaxInput = z.infer<typeof updateTaxSchema>;
