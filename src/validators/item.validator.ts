import { z } from "zod";
import {
  amountSchema,
  booleanQuery,
  masterCodeSchema,
  objectIdSchema,
  paginationSchema,
  text,
} from "./common.validator.ts";

const nameSchema = text(150).min(2, "Name must be at least 2 characters");

export const itemIdParamSchema = z.object({ itemId: objectIdSchema("item") });

export const listItemsQuerySchema = paginationSchema.extend({
  isActive: booleanQuery.optional(),
  search: text(100).optional(),
});

export const createItemSchema = z.object({
  code: masterCodeSchema(30),
  name: nameSchema,
  unit: text(20).min(1, "Unit is required").default("pcs"),
  price: amountSchema,
  taxId: objectIdSchema("tax"),
  description: text(300).default(""),
});

export const updateItemSchema = z
  .object({
    name: nameSchema.optional(),
    unit: text(20).min(1, "Unit is required").optional(),
    price: amountSchema.optional(),
    taxId: objectIdSchema("tax").optional(),
    description: text(300).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
