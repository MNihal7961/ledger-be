import type { Types } from "mongoose";
import { ROLES } from "../config/permissions.ts";
import { PermissionModel } from "../models/permission.model.ts";
import { type Role, RoleModel } from "../models/role.model.ts";
import { ApiError } from "../utils/ApiError.ts";

type RoleDoc = Pick<
  Role,
  "name" | "description" | "isSystem" | "permissions"
> & { _id: Types.ObjectId };

const toRoleView = (role: RoleDoc, keyById: Map<string, string>) => ({
  id: role._id.toString(),
  name: role.name,
  description: role.description,
  isSystem: role.isSystem,
  editable: role.name !== ROLES.ADMIN,
  permissions: role.permissions
    .map((id) => keyById.get(id.toString()))
    .filter((key): key is string => key !== undefined)
    .sort(),
});

const loadKeyById = async () => {
  const permissions = await PermissionModel.find().select("key").lean();
  return new Map(
    permissions.map((permission) => [
      permission._id.toString(),
      permission.key,
    ]),
  );
};

export const listPermissions = async () => {
  const permissions = await PermissionModel.find()
    .select("key module action description")
    .sort({ module: 1, action: 1 })
    .lean();
  return permissions.map((permission) => ({
    id: permission._id.toString(),
    key: permission.key,
    module: permission.module,
    action: permission.action,
    description: permission.description,
  }));
};

export const listRoles = async () => {
  const [roles, keyById] = await Promise.all([
    RoleModel.find()
      .select("name description isSystem permissions")
      .sort({ name: 1 })
      .lean(),
    loadKeyById(),
  ]);
  return roles.map((role) => toRoleView(role, keyById));
};

export const updateRolePermissions = async (roleId: string, keys: string[]) => {
  const role = await RoleModel.findById(roleId).select("name").lean();
  if (!role) throw new ApiError(404, "ROLE_NOT_FOUND", "Role not found");
  if (role.name === ROLES.ADMIN) {
    throw new ApiError(
      400,
      "ROLE_LOCKED",
      "The Admin role always has every permission",
    );
  }

  const uniqueKeys = [...new Set(keys)];
  const permissions = await PermissionModel.find({ key: { $in: uniqueKeys } })
    .select("key")
    .lean();
  const known = new Set(permissions.map((permission) => permission.key));
  const unknown = uniqueKeys.filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "Request validation failed", {
      permissions: `Unknown permission: ${unknown.join(", ")}`,
    });
  }

  const updated = await RoleModel.findByIdAndUpdate(
    roleId,
    { $set: { permissions: permissions.map((permission) => permission._id) } },
    { returnDocument: "after" },
  )
    .select("name description isSystem permissions")
    .lean();
  if (!updated) throw new ApiError(404, "ROLE_NOT_FOUND", "Role not found");

  return toRoleView(
    updated,
    new Map(
      permissions.map((permission) => [
        permission._id.toString(),
        permission.key,
      ]),
    ),
  );
};
