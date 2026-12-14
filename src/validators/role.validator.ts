import { z } from "zod";

export const roleIdParamSchema = z.object({
  roleId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid role id"),
});

export const updateRolePermissionsSchema = z.object({
  permissions: z
    .array(
      z
        .string({ error: "Permission must be a string" })
        .trim()
        .min(1, "Permission must not be empty"),
      {
        error: "permissions must be an array of permission keys",
      },
    )
    .max(200),
});

export type UpdateRolePermissionsInput = z.infer<
  typeof updateRolePermissionsSchema
>;
