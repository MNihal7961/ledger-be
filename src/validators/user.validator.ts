import { z } from "zod";
import { USER_STATUSES } from "../models/user.model.ts";
import { emailSchema, passwordSchema } from "./auth.validator.ts";
import { objectIdSchema, paginationSchema, text } from "./common.validator.ts";

const nameSchema = z
  .string({ error: "Name is required" })
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(100);

const phoneSchema = text(20)
  .nullable()
  .transform((value) => value || null);

const statusSchema = z.enum(USER_STATUSES, {
  error: `Status must be one of: ${USER_STATUSES.join(", ")}`,
});

export const userIdParamSchema = z.object({ userId: objectIdSchema("user") });

export const listUsersQuerySchema = paginationSchema.extend({
  search: text(100).optional(),
  status: statusSchema.optional(),
});

export const createUserSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  phone: phoneSchema.default(null),
  status: statusSchema.default("active"),
});

export const updateUserSchema = z
  .object({
    name: nameSchema.optional(),
    phone: phoneSchema.optional(),
    status: statusSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");

export const setUserRolesSchema = z.object({
  assignments: z
    .array(
      z.object({
        branchId: objectIdSchema("branch").nullable(),
        roleId: objectIdSchema("role"),
      }),
      { error: "assignments must be an array" },
    )
    .max(100),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type RoleAssignmentInput = z.infer<
  typeof setUserRolesSchema
>["assignments"][number];
