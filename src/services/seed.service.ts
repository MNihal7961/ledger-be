import {
  DEFAULT_ROLES,
  PERMISSIONS,
  PERMISSION_KEYS,
  ROLES,
  type RoleName,
} from "../config/permissions.ts";
import type { Types } from "mongoose";
import { BranchModel } from "../models/branch.model.ts";
import { CompanyModel } from "../models/company.model.ts";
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

export type SeedUserInput = { name: string; email: string; password: string };

// Creates the user if the email isn't registered; an existing user's password is never changed.
const ensureUser = async ({ name, email, password }: SeedUserInput) => {
  const existing = await UserModel.findOne({ email }).select("_id").lean();
  if (existing) return { userId: existing._id, created: false };
  const user = await UserModel.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    status: "active",
    isEmailVerified: true,
  });
  return { userId: user._id, created: true };
};

const findRole = async (name: RoleName) => {
  const role = await RoleModel.findOne({ name }).select("_id").lean();
  if (!role) {
    throw new Error(
      `${name} role is missing: run seedPermissionsAndRoles first`,
    );
  }
  return role._id;
};

export const seedAdmin = async (input: SeedUserInput) => {
  const adminRoleId = await findRole(ROLES.ADMIN);
  const { userId, created } = await ensureUser(input);

  const assignment = await UserBranchRoleModel.findOneAndUpdate(
    { userId, companyId: null, branchId: null },
    { $setOnInsert: { roleId: adminRoleId, isActive: true } },
    { upsert: true, returnDocument: "after" },
  ).lean();

  return {
    userId: userId.toString(),
    userCreated: created,
    hasGlobalAdminRole:
      assignment.roleId.equals(adminRoleId) && assignment.isActive,
  };
};

const DEMO_COMPANY = {
  code: "DEMO",
  name: "Demo Trading LLC",
  baseCurrency: "AED",
};

const DEMO_BRANCHES = [
  { code: "DXB", name: "Dubai" },
  { code: "AUH", name: "Abu Dhabi" },
] as const;

type DemoBranchCode = (typeof DEMO_BRANCHES)[number]["code"];

// Each user's role per branch. The accountant has a different role in each branch.
const DEMO_USERS: {
  name: string;
  email: string;
  roles: Record<DemoBranchCode, RoleName>;
}[] = [
  {
    name: "Demo Accountant",
    email: "accountant@ledger.com",
    roles: { DXB: ROLES.ACCOUNTANT, AUH: ROLES.VIEWER },
  },
  {
    name: "Demo Clerk",
    email: "clerk@ledger.com",
    roles: { DXB: ROLES.CLERK, AUH: ROLES.CLERK },
  },
  {
    name: "Demo Viewer",
    email: "viewer@ledger.com",
    roles: { DXB: ROLES.VIEWER, AUH: ROLES.VIEWER },
  },
];

export const seedDemoCompany = async () => {
  const company = await CompanyModel.findOneAndUpdate(
    { code: DEMO_COMPANY.code },
    { $setOnInsert: DEMO_COMPANY },
    { upsert: true, returnDocument: "after" },
  ).lean();

  const branchIds = {} as Record<DemoBranchCode, Types.ObjectId>;
  for (const branch of DEMO_BRANCHES) {
    const doc = await BranchModel.findOneAndUpdate(
      { companyId: company._id, code: branch.code },
      { $setOnInsert: { name: branch.name } },
      { upsert: true, returnDocument: "after" },
    ).lean();
    branchIds[branch.code] = doc._id;
  }

  return { companyId: company._id, branchIds };
};

export const seedDemoUsers = async (
  password: string,
  { companyId, branchIds }: Awaited<ReturnType<typeof seedDemoCompany>>,
) => {
  const results: { email: string; created: boolean }[] = [];

  for (const demoUser of DEMO_USERS) {
    const { userId, created } = await ensureUser({
      name: demoUser.name,
      email: demoUser.email,
      password,
    });

    for (const [code, roleName] of Object.entries(demoUser.roles) as [
      DemoBranchCode,
      RoleName,
    ][]) {
      await UserBranchRoleModel.updateOne(
        { userId, companyId, branchId: branchIds[code] },
        { $setOnInsert: { roleId: await findRole(roleName), isActive: true } },
        { upsert: true },
      );
    }
    results.push({ email: demoUser.email, created });
  }

  return results;
};
