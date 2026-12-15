import { z } from "zod";
import { objectIdSchema, text } from "./common.validator.ts";

const nameSchema = z
  .string({ error: "Name is required" })
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(100);

const email = z.union([
  z.literal(""),
  z.email({ error: "Enter a valid email address" }),
]);

export const companyIdParamSchema = z.object({
  companyId: objectIdSchema("company"),
});

export const branchIdParamSchema = z.object({
  branchId: objectIdSchema("branch"),
});

export const createCompanySchema = z.object({
  name: nameSchema,
  code: z
    .string({ error: "Code is required" })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,10}$/, "Code must be 2–10 letters or digits"),
  baseCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code such as AED")
    .default("AED"),
  trn: text(30).default(""),
  address: text(300).default(""),
  phone: text(30).default(""),
  email: email.default(""),
  makerChecker: z.boolean().default(false),
});

export const updateCompanySchema = z
  .object({
    name: nameSchema.optional(),
    trn: text(30).optional(),
    address: text(300).optional(),
    phone: text(30).optional(),
    email: email.optional(),
    isActive: z.boolean().optional(),
    makerChecker: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export const createBranchSchema = z.object({
  name: nameSchema,
  code: z
    .string({ error: "Code is required" })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,5}$/, "Code must be 2–5 letters or digits, e.g. DXB"),
  address: text(300).default(""),
  phone: text(30).default(""),
});

export const updateBranchSchema = z
  .object({
    name: nameSchema.optional(),
    address: text(300).optional(),
    phone: text(30).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
