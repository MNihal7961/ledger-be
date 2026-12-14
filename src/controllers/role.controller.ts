import type { Request, Response } from "express";
import * as roleService from "../services/role.service.ts";
import {
  roleIdParamSchema,
  updateRolePermissionsSchema,
} from "../validators/role.validator.ts";

export const listPermissions = async (_req: Request, res: Response) => {
  res.json({ permissions: await roleService.listPermissions() });
};

export const listRoles = async (_req: Request, res: Response) => {
  res.json({ roles: await roleService.listRoles() });
};

export const updatePermissions = async (req: Request, res: Response) => {
  const { roleId } = roleIdParamSchema.parse(req.params);
  const { permissions } = updateRolePermissionsSchema.parse(req.body ?? {});
  res.json(await roleService.updateRolePermissions(roleId, permissions));
};
