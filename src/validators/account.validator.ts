import { z } from "zod";
import { ACCOUNT_GROUPS } from "../models/account.model.ts";
import {
  booleanQuery,
  masterCodeSchema,
  objectIdSchema,
  text,
} from "./common.validator.ts";

const nameSchema = text(100).min(2, "Name must be at least 2 characters");
const groupSchema = z.enum(ACCOUNT_GROUPS, {
  error: `Group must be one of: ${ACCOUNT_GROUPS.join(", ")}`,
});

export const accountIdParamSchema = z.object({
  accountId: objectIdSchema("account"),
});

export const listAccountsQuerySchema = z.object({
  group: groupSchema.optional(),
  isActive: booleanQuery.optional(),
  isCashBank: booleanQuery.optional(),
  search: text(100).optional(),
});

export const createAccountSchema = z
  .object({
    code: masterCodeSchema(20),
    name: nameSchema,
    group: groupSchema,
    isCashBank: z.boolean().default(false),
    description: text(300).default(""),
  })
  .refine((data) => !data.isCashBank || data.group === "asset", {
    path: ["isCashBank"],
    message: "Only asset accounts can be cash or bank accounts",
  });

export const updateAccountSchema = z
  .object({
    name: nameSchema.optional(),
    group: groupSchema.optional(),
    isCashBank: z.boolean().optional(),
    description: text(300).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;
export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
