import {
  DEFAULT_ROLES,
  PERMISSIONS,
  PERMISSION_KEYS,
  ROLES,
  type RoleName,
} from "../config/permissions.ts";
import { PermissionModel } from "../models/permission.model.ts";
import { RoleModel } from "../models/role.model.ts";
import { UserModel } from "../models/user.model.ts";
import { UserBranchRoleModel } from "../models/userBranchRole.model.ts";
import { hashPassword } from "../utils/password.ts";

// Idempotent. New permissions are inserted and Admin is granted every permission;
// the other default roles are only created if missing, so permission changes made by an
// Admin are kept on re-runs.
export const seedPermissionsAndRoles = async () => {
  await PermissionModel.bulkWrite(
    PERMISSION_KEYS.map((key) => {
      const [module, action] = key.split(".");
      return {
        updateOne: {
          filter: { key },
          update: {
            $set: { description: PERMISSIONS[key] },
            $setOnInsert: { module, action },
          },
          upsert: true,
        },
      };
    }),
  );

  const permissions = await PermissionModel.find({
    key: { $in: PERMISSION_KEYS },
  })
    .select("key")
    .lean();
  const idByKey = new Map(
    permissions.map((permission) => [permission.key, permission._id]),
  );

  for (const [name, role] of Object.entries(DEFAULT_ROLES) as [
    RoleName,
    (typeof DEFAULT_ROLES)[RoleName],
  ][]) {
    const permissionIds = role.permissions
      .map((key) => idByKey.get(key))
      .filter((id) => id !== undefined);
    const update =
      name === ROLES.ADMIN
        ? {
            $setOnInsert: { description: role.description, isSystem: true },
            $addToSet: { permissions: { $each: permissionIds } },
          }
        : {
            $setOnInsert: {
              description: role.description,
              isSystem: true,
              permissions: permissionIds,
            },
          };
    await RoleModel.updateOne({ name }, update, { upsert: true });
  }
};

export type SeedAdminInput = { name: string; email: string; password: string };

// Creates the admin user if the email isn't registered (an existing user's password is
// never changed) and makes sure it has the global Admin role.
export const seedAdmin = async ({ name, email, password }: SeedAdminInput) => {
  const adminRole = await RoleModel.findOne({ name: ROLES.ADMIN })
    .select("_id")
    .lean();
  if (!adminRole)
    throw new Error("Admin role is missing: run seedPermissionsAndRoles first");

  const existing = await UserModel.findOne({ email }).select("_id").lean();
  const userId =
    existing?._id ??
    (
      await UserModel.create({
        name,
        email,
        passwordHash: await hashPassword(password),
        status: "active",
        isEmailVerified: true,
      })
    )._id;

  const assignment = await UserBranchRoleModel.findOneAndUpdate(
    { userId, companyId: null, branchId: null },
    { $setOnInsert: { roleId: adminRole._id, isActive: true } },
    { upsert: true, returnDocument: "after" },
  ).lean();

  return {
    userId: userId.toString(),
    userCreated: !existing,
    hasGlobalAdminRole:
      assignment.roleId.equals(adminRole._id) && assignment.isActive,
  };
};
