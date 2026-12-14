import { Types } from "mongoose";
import type { PermissionKey } from "../config/permissions.ts";
import { PermissionModel } from "../models/permission.model.ts";
import { RoleModel } from "../models/role.model.ts";
import { UserBranchRoleModel } from "../models/userBranchRole.model.ts";
import { ApiError } from "../utils/ApiError.ts";

type RoleWithPermissions = { id: string; name: string; permissions: string[] };

export type RoleAssignment = {
  scope: "global" | "branch";
  companyId: string | null;
  branchId: string | null;
  role: { id: string; name: string };
  permissions: string[];
};

const GLOBAL_SCOPE = { companyId: null, branchId: null };

export const loadRoles = async (
  roleIds: Types.ObjectId[],
): Promise<Map<string, RoleWithPermissions>> => {
  if (roleIds.length === 0) return new Map();

  const roles = await RoleModel.find({ _id: { $in: roleIds } })
    .select("name permissions")
    .lean();
  const permissions = await PermissionModel.find({
    _id: { $in: roles.flatMap((role) => role.permissions) },
  })
    .select("key")
    .lean();
  const keyById = new Map(
    permissions.map((permission) => [
      permission._id.toString(),
      permission.key,
    ]),
  );

  return new Map(
    roles.map((role) => [
      role._id.toString(),
      {
        id: role._id.toString(),
        name: role.name,
        permissions: role.permissions
          .map((id) => keyById.get(id.toString()))
          .filter((key): key is string => key !== undefined)
          .sort(),
      },
    ]),
  );
};

export const getPermissionKeys = async (
  userId: string,
  branchId?: string,
): Promise<Set<string>> => {
  const scopes = branchId
    ? [GLOBAL_SCOPE, { branchId: new Types.ObjectId(branchId) }]
    : [GLOBAL_SCOPE];
  const assignments = await UserBranchRoleModel.find({
    userId,
    isActive: true,
    $or: scopes,
  })
    .select("roleId")
    .lean();

  const roles = await loadRoles(
    assignments.map((assignment) => assignment.roleId),
  );
  return new Set([...roles.values()].flatMap((role) => role.permissions));
};

export const assertPermission = async (
  userId: string,
  branchId: string | undefined,
  permission: PermissionKey,
) => {
  const permissions = await getPermissionKeys(userId, branchId);
  if (!permissions.has(permission)) {
    throw new ApiError(
      403,
      "AUTH_PERMISSION_DENIED",
      `You do not have the "${permission}" permission`,
    );
  }
};

export const getRoleAssignments = async (
  userId: string,
): Promise<RoleAssignment[]> => {
  const assignments = await UserBranchRoleModel.find({ userId, isActive: true })
    .select("companyId branchId roleId")
    .lean();
  const roles = await loadRoles(
    assignments.map((assignment) => assignment.roleId),
  );

  return assignments.flatMap((assignment) => {
    const role = roles.get(assignment.roleId.toString());
    if (!role) return [];
    return [
      {
        scope: assignment.branchId ? "branch" : "global",
        companyId: assignment.companyId?.toString() ?? null,
        branchId: assignment.branchId?.toString() ?? null,
        role: { id: role.id, name: role.name },
        permissions: role.permissions,
      },
    ];
  });
};
