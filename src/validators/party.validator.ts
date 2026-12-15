import { z } from "zod";
import { PARTY_TYPES } from "../models/party.model.ts";
import {
  amountSchema,
  booleanQuery,
  currencySchema,
  masterCodeSchema,
  objectIdSchema,
  paginationSchema,
  text,
} from "./common.validator.ts";

const nameSchema = text(150).min(2, "Name must be at least 2 characters");
const typeSchema = z.enum(PARTY_TYPES, {
  error: "Type must be customer or supplier",
});
const emailSchema = z.union([
  z.literal(""),
  z.email({ error: "Enter a valid email address" }),
]);

export const partyIdParamSchema = z.object({
  partyId: objectIdSchema("party"),
});

export const listPartiesQuerySchema = paginationSchema.extend({
  type: typeSchema.optional(),
  isActive: booleanQuery.optional(),
  search: text(100).optional(),
});

export const createPartySchema = z.object({
  type: typeSchema,
  code: masterCodeSchema(20),
  name: nameSchema,
  email: emailSchema.default(""),
  phone: text(30).default(""),
  address: text(300).default(""),
  trn: text(30).default(""),
  currency: currencySchema.optional(),
  creditLimit: amountSchema.nullable().default(null),
});

export const updatePartySchema = z
  .object({
    name: nameSchema.optional(),
    email: emailSchema.optional(),
    phone: text(30).optional(),
    address: text(300).optional(),
    trn: text(30).optional(),
    creditLimit: amountSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export type ListPartiesQuery = z.infer<typeof listPartiesQuerySchema>;
export type CreatePartyInput = z.infer<typeof createPartySchema>;
export type UpdatePartyInput = z.infer<typeof updatePartySchema>;
