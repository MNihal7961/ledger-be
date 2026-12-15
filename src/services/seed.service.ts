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
import { FinancialYearModel } from "../models/financialYear.model.ts";
import { ItemModel } from "../models/item.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { PermissionModel } from "../models/permission.model.ts";
import { RoleModel } from "../models/role.model.ts";
import { TaxModel } from "../models/tax.model.ts";
import { UserModel } from "../models/user.model.ts";
import { UserBranchRoleModel } from "../models/userBranchRole.model.ts";
import { hashPassword } from "../utils/password.ts";
import { ensureCompanyDefaults } from "./companyDefaults.service.ts";

// Idempotent. Admin always gets every permission. Other default roles get their full
// default list when created, and afterwards only permissions added to the catalog since the
// last run, so changes an Admin made to them are kept.
export const seedPermissionsAndRoles = async () => {
  const result = await PermissionModel.bulkWrite(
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
  const newKeys = new Set(
    Object.keys(result.upsertedIds).map(
      (index) => PERMISSION_KEYS[Number(index)],
    ),
  );

  for (const [name, role] of Object.entries(DEFAULT_ROLES) as [
    RoleName,
    (typeof DEFAULT_ROLES)[RoleName],
  ][]) {
    const isNewRole = !(await RoleModel.exists({ name }));
    const keys =
      name === ROLES.ADMIN || isNewRole
        ? role.permissions
        : role.permissions.filter((key) => newKeys.has(key));
    const permissionIds = keys
      .map((key) => idByKey.get(key))
      .filter((id) => id !== undefined);
    await RoleModel.updateOne(
      { name },
      {
        $setOnInsert: { description: role.description, isSystem: true },
        $addToSet: { permissions: { $each: permissionIds } },
      },
      { upsert: true },
    );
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

const DEMO_PARTIES = [
  {
    type: "customer",
    code: "C001",
    name: "Al Noor Trading",
    creditLimit: 5_000_000,
  },
  {
    type: "customer",
    code: "C002",
    name: "Gulf Retail LLC",
    creditLimit: null,
  },
  {
    type: "supplier",
    code: "S001",
    name: "Emirates Supplies",
    creditLimit: null,
  },
  {
    type: "supplier",
    code: "S002",
    name: "Desert Wholesale",
    creditLimit: null,
  },
  {
    type: "customer",
    code: "C003",
    name: "Atlantic Imports Inc",
    creditLimit: null,
    currency: "USD",
  },
  {
    type: "supplier",
    code: "S003",
    name: "Pacific Components Ltd",
    creditLimit: null,
    currency: "USD",
  },
] as const;

// Item A and Item B are the assignment's worked example (prices in fils).
const DEMO_ITEMS = [
  { code: "ITEM-A", name: "Item A", price: 12_550, taxCode: "VAT5" },
  { code: "ITEM-B", name: "Item B", price: 9_999, taxCode: "VAT5" },
  {
    code: "ITEM-C",
    name: "Item C (zero-rated)",
    price: 5_000,
    taxCode: "VAT0",
  },
] as const;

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

  await ensureCompanyDefaults(company._id);

  const thisYear = new Date().getUTCFullYear();
  await FinancialYearModel.bulkWrite(
    [thisYear, thisYear + 1].map((year) => ({
      updateOne: {
        filter: { companyId: company._id, code: String(year) },
        update: {
          $setOnInsert: {
            name: `FY ${year}`,
            startDate: new Date(Date.UTC(year, 0, 1)),
            endDate: new Date(Date.UTC(year, 11, 31)),
          },
        },
        upsert: true,
      },
    })),
  );

  await PartyModel.bulkWrite(
    DEMO_PARTIES.map(({ code, ...party }) => ({
      updateOne: {
        filter: { companyId: company._id, code },
        update: {
          $setOnInsert: {
            currency: company.baseCurrency,
            ...party,
          },
        },
        upsert: true,
      },
    })),
  );
  await PartyModel.updateMany(
    { companyId: company._id, currency: { $exists: false } },
    { $set: { currency: company.baseCurrency } },
  );

  const taxes = await TaxModel.find({ companyId: company._id })
    .select("code")
    .lean();
  const taxIdByCode = new Map(taxes.map((tax) => [tax.code, tax._id]));
  await ItemModel.bulkWrite(
    DEMO_ITEMS.map(({ code, name, price, taxCode }) => ({
      updateOne: {
        filter: { companyId: company._id, code },
        update: {
          $setOnInsert: { name, price, taxId: taxIdByCode.get(taxCode) },
        },
        upsert: true,
      },
    })),
  );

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
