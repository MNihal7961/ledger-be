import { Types } from "mongoose";
import { AccountModel, type AccountGroup } from "../models/account.model.ts";
import { BranchModel } from "../models/branch.model.ts";
import { FinancialYearModel } from "../models/financialYear.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import type { ReportScopeKind } from "../validators/report.validator.ts";
import { getPermissionKeys } from "./permission.service.ts";

export type BranchRef = { id: string; code: string; name: string };

export type ReportScope = {
  kind: ReportScopeKind;
  companyId: Types.ObjectId;
  branches: BranchRef[];
  match: { companyId: Types.ObjectId; branchId?: Types.ObjectId };
};

export const resolveReportScope = async (
  ctx: BranchContext,
  userId: string,
  kind: ReportScopeKind,
): Promise<ReportScope> => {
  const companyId = new Types.ObjectId(ctx.companyId);
  if (kind === "branch") {
    const branch = await BranchModel.findById(ctx.branchId)
      .select("code name")
      .lean();
    return {
      kind,
      companyId,
      branches: [
        { id: ctx.branchId, code: ctx.branchCode, name: branch?.name ?? "" },
      ],
      match: { companyId, branchId: new Types.ObjectId(ctx.branchId) },
    };
  }

  const globalPermissions = await getPermissionKeys(userId);
  if (!globalPermissions.has("report.view")) {
    throw new ApiError(
      403,
      "REPORT_SCOPE_DENIED",
      "The all-branches view needs report.view on a company-wide role (Admin)",
      { scope: "Not allowed" },
    );
  }
  const branches = await BranchModel.find({ companyId })
    .select("code name")
    .sort({ code: 1 })
    .lean();
  return {
    kind,
    companyId,
    branches: branches.map((branch) => ({
      id: branch._id.toString(),
      code: branch.code,
      name: branch.name,
    })),
    match: { companyId },
  };
};

export type AccountRef = {
  id: string;
  code: string;
  name: string;
  group: AccountGroup;
  systemKey: string | null;
};

export const loadAccounts = async (companyId: Types.ObjectId) => {
  const accounts = await AccountModel.find({ companyId })
    .select("code name group systemKey")
    .lean();
  return new Map<string, AccountRef>(
    accounts.map((account) => [
      account._id.toString(),
      {
        id: account._id.toString(),
        code: account.code,
        name: account.name,
        group: account.group,
        systemKey: account.systemKey ?? null,
      },
    ]),
  );
};

export const financialYearStart = async (
  companyId: Types.ObjectId,
  date: Date,
) => {
  const year = await FinancialYearModel.findOne({
    companyId,
    startDate: { $lte: date },
    endDate: { $gte: date },
  })
    .select("code startDate")
    .lean();
  return {
    code: year?.code ?? null,
    start: year?.startDate ?? new Date(Date.UTC(date.getUTCFullYear(), 0, 1)),
  };
};

export const accountView = (account: AccountRef) => ({
  id: account.id,
  code: account.code,
  name: account.name,
  group: account.group,
});

export type BranchAmounts = Map<string, number>;

export const addTo = (map: BranchAmounts, branchId: string, value: number) =>
  map.set(branchId, (map.get(branchId) ?? 0) + value);

export const scopeInfo = (scope: ReportScope) => ({
  scope: scope.kind,
  branches: scope.branches.map((branch) => ({
    id: branch.id,
    code: branch.code,
    name: branch.name,
  })),
});
