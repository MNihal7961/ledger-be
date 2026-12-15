import { Types } from "mongoose";
import { BranchModel } from "../models/branch.model.ts";
import { CompanyModel } from "../models/company.model.ts";
import { UserBranchRoleModel } from "../models/userBranchRole.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { loadRoles } from "./permission.service.ts";

const GLOBAL_SCOPE = { companyId: null, branchId: null };

// The branch a request acts on: it must exist, be active, belong to an active company, and
// the user needs a role in it or a global role. companyId always comes from the branch.
export const resolveBranchContext = async (
  userId: string,
  branchId: string,
): Promise<BranchContext> => {
  const branch = await BranchModel.findById(branchId)
    .select("companyId code isActive")
    .lean();
  if (!branch) throw new ApiError(404, "BRANCH_NOT_FOUND", "Branch not found");

  const [hasAccess, company] = await Promise.all([
    UserBranchRoleModel.exists({
      userId,
      isActive: true,
      $or: [GLOBAL_SCOPE, { branchId: branch._id }],
    }),
    CompanyModel.findById(branch.companyId).select("isActive").lean(),
  ]);
  if (!hasAccess) {
    throw new ApiError(
      403,
      "BRANCH_ACCESS_DENIED",
      "You do not have access to this branch",
    );
  }
  if (!branch.isActive || !company?.isActive) {
    throw new ApiError(403, "BRANCH_INACTIVE", "This branch is inactive");
  }

  return {
    branchId: branch._id.toString(),
    branchCode: branch.code,
    companyId: branch.companyId.toString(),
  };
};

// Branches for the branch switcher, each with the user's roles and permissions there.
export const listAccessibleBranches = async (userId: string) => {
  const assignments = await UserBranchRoleModel.find({ userId, isActive: true })
    .select("branchId roleId")
    .lean();
  if (assignments.length === 0) return [];

  const globalRoleIds = assignments
    .filter((assignment) => assignment.branchId == null)
    .map((assignment) => assignment.roleId);
  const branchRoleIds = new Map<string, Types.ObjectId>();
  for (const assignment of assignments) {
    if (assignment.branchId) {
      branchRoleIds.set(assignment.branchId.toString(), assignment.roleId);
    }
  }

  const branchFilter =
    globalRoleIds.length > 0
      ? { isActive: true }
      : {
          isActive: true,
          _id: {
            $in: [...branchRoleIds.keys()].map((id) => new Types.ObjectId(id)),
          },
        };
  const branches = await BranchModel.find(branchFilter)
    .select("companyId code name")
    .sort({ code: 1 })
    .lean();

  const [companies, roles] = await Promise.all([
    CompanyModel.find({
      _id: { $in: branches.map((branch) => branch.companyId) },
      isActive: true,
    })
      .select("code name baseCurrency makerChecker")
      .lean(),
    loadRoles(assignments.map((assignment) => assignment.roleId)),
  ]);
  const companyById = new Map(
    companies.map((company) => [company._id.toString(), company]),
  );

  return branches
    .flatMap((branch) => {
      const company = companyById.get(branch.companyId.toString());
      if (!company) return [];

      const branchRoleId = branchRoleIds.get(branch._id.toString());
      const branchRoles = [
        ...globalRoleIds,
        ...(branchRoleId ? [branchRoleId] : []),
      ]
        .map((roleId) => roles.get(roleId.toString()))
        .filter((role) => role !== undefined);

      return [
        {
          id: branch._id.toString(),
          code: branch.code,
          name: branch.name,
          company: {
            id: company._id.toString(),
            code: company.code,
            name: company.name,
            baseCurrency: company.baseCurrency,
            makerChecker: company.makerChecker ?? false,
          },
          roles: [...new Set(branchRoles.map((role) => role.name))].sort(),
          permissions: [
            ...new Set(branchRoles.flatMap((role) => role.permissions)),
          ].sort(),
        },
      ];
    })
    .sort((a, b) => a.company.name.localeCompare(b.company.name));
};
