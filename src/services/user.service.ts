import mongoose, { Types } from "mongoose";
import { BranchModel } from "../models/branch.model.ts";
import { CompanyModel } from "../models/company.model.ts";
import { RefreshSessionModel } from "../models/refreshSession.model.ts";
import { RoleModel } from "../models/role.model.ts";
import { type User, type UserStatus, UserModel } from "../models/user.model.ts";
import { UserBranchRoleModel } from "../models/userBranchRole.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { duplicateKeyFields, escapeRegex } from "../utils/mongo.ts";
import { hashPassword } from "../utils/password.ts";
import type {
  CreateUserInput,
  ListUsersQuery,
  RoleAssignmentInput,
  UpdateUserInput,
} from "../validators/user.validator.ts";
import { getPermissionKeys, loadRoles } from "./permission.service.ts";

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: UserStatus;
  isEmailVerified: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export const toPublicUser = (
  user: User & { _id: Types.ObjectId },
): PublicUser => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  phone: user.phone ?? null,
  status: user.status,
  isEmailVerified: user.isEmailVerified,
  lastLoginAt: user.lastLoginAt ?? null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

type Ref = { id: string; code: string; name: string };

export type AssignmentView = {
  id: string;
  scope: "global" | "branch";
  company: Ref | null;
  branch: Ref | null;
  role: { id: string; name: string };
  isActive: boolean;
};

const USER_FIELDS =
  "name email phone status isEmailVerified lastLoginAt createdAt updatedAt";

const userNotFound = () =>
  new ApiError(404, "USER_NOT_FOUND", "User not found");

const toRef = (doc: { _id: Types.ObjectId; code: string; name: string }) => ({
  id: doc._id.toString(),
  code: doc.code,
  name: doc.name,
});

const loadAssignments = async (userIds: Types.ObjectId[]) => {
  const assignments = await UserBranchRoleModel.find({
    userId: { $in: userIds },
  })
    .select("userId companyId branchId roleId isActive")
    .lean();

  const [branches, companies, roles] = await Promise.all([
    BranchModel.find({
      _id: {
        $in: assignments.flatMap((a) => (a.branchId ? [a.branchId] : [])),
      },
    })
      .select("code name")
      .lean(),
    CompanyModel.find({
      _id: {
        $in: assignments.flatMap((a) => (a.companyId ? [a.companyId] : [])),
      },
    })
      .select("code name")
      .lean(),
    RoleModel.find({ _id: { $in: assignments.map((a) => a.roleId) } })
      .select("name")
      .lean(),
  ]);
  const branchById = new Map(branches.map((b) => [b._id.toString(), toRef(b)]));
  const companyById = new Map(
    companies.map((c) => [c._id.toString(), toRef(c)]),
  );
  const roleById = new Map(roles.map((r) => [r._id.toString(), r.name]));

  const byUser = new Map<string, AssignmentView[]>();
  for (const assignment of assignments) {
    const roleName = roleById.get(assignment.roleId.toString());
    if (!roleName) continue;
    const views = byUser.get(assignment.userId.toString()) ?? [];
    views.push({
      id: assignment._id.toString(),
      scope: assignment.branchId ? "branch" : "global",
      company: assignment.companyId
        ? (companyById.get(assignment.companyId.toString()) ?? null)
        : null,
      branch: assignment.branchId
        ? (branchById.get(assignment.branchId.toString()) ?? null)
        : null,
      role: { id: assignment.roleId.toString(), name: roleName },
      isActive: assignment.isActive,
    });
    byUser.set(assignment.userId.toString(), views);
  }

  for (const views of byUser.values()) {
    views.sort((a, b) =>
      (a.branch?.code ?? "").localeCompare(b.branch?.code ?? ""),
    );
  }
  return byUser;
};

// Union of the user's permissions across every branch and their global role.
const allPermissionKeys = async (userId: string) => {
  const assignments = await UserBranchRoleModel.find({ userId, isActive: true })
    .select("roleId")
    .lean();
  const roles = await loadRoles(assignments.map((a) => a.roleId));
  return new Set([...roles.values()].flatMap((role) => role.permissions));
};

// Someone with user.manage can't act on a user who has more permissions than they do,
// or hand out a role with more permissions than they have (privilege escalation).
const assertCanManage = async (actorId: string, targetId: string) => {
  const [actorPermissions, targetPermissions] = await Promise.all([
    getPermissionKeys(actorId),
    allPermissionKeys(targetId),
  ]);
  if ([...targetPermissions].some((key) => !actorPermissions.has(key))) {
    throw new ApiError(
      403,
      "USER_MANAGE_DENIED",
      "You cannot manage a user who has permissions you don't have",
    );
  }
  return actorPermissions;
};

const findUser = async (userId: string) => {
  const user = await UserModel.findById(userId).select(USER_FIELDS).lean();
  if (!user) throw userNotFound();
  return user;
};

export const listUsers = async ({
  page,
  limit,
  search,
  status,
}: ListUsersQuery) => {
  const filter: {
    status?: UserStatus;
    $or?: ({ name: RegExp } | { email: RegExp })[];
  } = {};
  if (status) filter.status = status;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [users, total] = await Promise.all([
    UserModel.find(filter)
      .select(USER_FIELDS)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    UserModel.countDocuments(filter),
  ]);
  const assignments = await loadAssignments(users.map((user) => user._id));

  return {
    users: users.map((user) => ({
      ...toPublicUser(user),
      assignments: assignments.get(user._id.toString()) ?? [],
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

export const getUser = async (userId: string) => {
  const user = await findUser(userId);
  const assignments = await loadAssignments([user._id]);
  return {
    ...toPublicUser(user),
    assignments: assignments.get(user._id.toString()) ?? [],
  };
};

export const createUser = async ({ password, ...input }: CreateUserInput) => {
  try {
    const user = await UserModel.create({
      ...input,
      passwordHash: await hashPassword(password),
    });
    return { ...toPublicUser(user.toObject()), assignments: [] };
  } catch (err) {
    if (duplicateKeyFields(err)?.includes("email")) {
      throw new ApiError(409, "USER_EMAIL_TAKEN", "Email is already in use", {
        email: "Already in use",
      });
    }
    throw err;
  }
};

export const updateUser = async (
  actorId: string,
  userId: string,
  input: UpdateUserInput,
) => {
  if (actorId === userId && input.status !== undefined) {
    throw new ApiError(
      400,
      "CANNOT_CHANGE_OWN_STATUS",
      "You cannot change your own status",
      { status: "You cannot change your own status" },
    );
  }
  await findUser(userId);
  await assertCanManage(actorId, userId);

  await UserModel.updateOne(
    { _id: userId },
    { $set: input },
    { runValidators: true },
  );
  if (input.status && input.status !== "active") {
    await RefreshSessionModel.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "user_inactive" } },
    );
  }
  return getUser(userId);
};

const invalid = (fields: Record<string, string>) =>
  new ApiError(400, "VALIDATION_ERROR", "Request validation failed", fields);

// Replaces all of the user's role assignments. branchId null = global role.
export const setUserRoles = async (
  actorId: string,
  userId: string,
  assignments: RoleAssignmentInput[],
) => {
  if (actorId === userId) {
    throw new ApiError(
      400,
      "CANNOT_CHANGE_OWN_ROLES",
      "You cannot change your own roles",
    );
  }
  await findUser(userId);

  const seen = new Set<string>();
  assignments.forEach(({ branchId }, i) => {
    const scope = branchId?.toLowerCase() ?? "global";
    if (seen.has(scope)) {
      throw invalid({
        [`assignments.${i}.branchId`]: branchId
          ? "Only one role per branch"
          : "Only one global role",
      });
    }
    seen.add(scope);
  });

  const branchIds = assignments.flatMap((a) =>
    a.branchId ? [a.branchId] : [],
  );
  const [branches, roles] = await Promise.all([
    BranchModel.find({ _id: { $in: branchIds } })
      .select("companyId")
      .lean(),
    loadRoles(assignments.map((a) => new Types.ObjectId(a.roleId))),
  ]);
  const companyByBranch = new Map(
    branches.map((b) => [b._id.toString(), b.companyId]),
  );

  const docs = assignments.map(({ branchId, roleId }, i) => {
    const role = roles.get(roleId.toLowerCase());
    if (!role) throw invalid({ [`assignments.${i}.roleId`]: "Role not found" });
    if (!branchId) {
      return {
        userId,
        companyId: null,
        branchId: null,
        roleId,
        isActive: true,
      };
    }
    const companyId = companyByBranch.get(branchId.toLowerCase());
    if (!companyId) {
      throw invalid({ [`assignments.${i}.branchId`]: "Branch not found" });
    }
    return { userId, companyId, branchId, roleId, isActive: true };
  });

  const actorPermissions = await assertCanManage(actorId, userId);
  const grantsMore = [...roles.values()].some((role) =>
    role.permissions.some((key) => !actorPermissions.has(key)),
  );
  if (grantsMore) {
    throw new ApiError(
      403,
      "ROLE_ASSIGNMENT_DENIED",
      "You cannot assign a role with permissions you don't have",
    );
  }

  await mongoose.connection.transaction(async (session) => {
    await UserBranchRoleModel.deleteMany({ userId }, { session });
    if (docs.length > 0)
      await UserBranchRoleModel.insertMany(docs, { session });
  });

  return getUser(userId);
};
