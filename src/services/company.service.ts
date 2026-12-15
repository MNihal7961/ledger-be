import mongoose, { type Types } from "mongoose";
import { type Branch, BranchModel } from "../models/branch.model.ts";
import { type Company, CompanyModel } from "../models/company.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatDateOnly } from "../utils/date.ts";
import { duplicateKeyFields } from "../utils/mongo.ts";
import { ensureCompanyDefaults } from "./companyDefaults.service.ts";
import type {
  CreateBranchInput,
  CreateCompanyInput,
  UpdateBranchInput,
  UpdateCompanyInput,
} from "../validators/company.validator.ts";

type WithId<T> = T & { _id: Types.ObjectId };

const COMPANY_FIELDS =
  "name code baseCurrency trn address phone email isActive lockDate makerChecker createdAt updatedAt";
const BRANCH_FIELDS =
  "companyId name code address phone isActive createdAt updatedAt";

const toCompanyView = (company: WithId<Company>) => ({
  id: company._id.toString(),
  name: company.name,
  code: company.code,
  baseCurrency: company.baseCurrency,
  trn: company.trn,
  address: company.address,
  phone: company.phone,
  email: company.email,
  isActive: company.isActive,
  lockDate: company.lockDate ? formatDateOnly(company.lockDate) : null,
  makerChecker: company.makerChecker ?? false,
  createdAt: company.createdAt,
  updatedAt: company.updatedAt,
});

const toBranchView = (branch: WithId<Branch>) => ({
  id: branch._id.toString(),
  companyId: branch.companyId.toString(),
  name: branch.name,
  code: branch.code,
  address: branch.address,
  phone: branch.phone,
  isActive: branch.isActive,
  createdAt: branch.createdAt,
  updatedAt: branch.updatedAt,
});

const companyNotFound = () =>
  new ApiError(404, "COMPANY_NOT_FOUND", "Company not found");
const branchNotFound = () =>
  new ApiError(404, "BRANCH_NOT_FOUND", "Branch not found");

const companyConflict = (err: unknown) => {
  const fields = duplicateKeyFields(err);
  if (!fields) return err;
  return fields.includes("code")
    ? new ApiError(
        409,
        "COMPANY_CODE_TAKEN",
        "Company code is already in use",
        {
          code: "Already in use",
        },
      )
    : new ApiError(
        409,
        "COMPANY_NAME_TAKEN",
        "Company name is already in use",
        {
          name: "Already in use",
        },
      );
};

const branchConflict = (err: unknown) => {
  const fields = duplicateKeyFields(err);
  if (!fields) return err;
  return fields.includes("code")
    ? new ApiError(
        409,
        "BRANCH_CODE_TAKEN",
        "This company already has a branch with this code",
        { code: "Already in use" },
      )
    : new ApiError(
        409,
        "BRANCH_NAME_TAKEN",
        "This company already has a branch with this name",
        { name: "Already in use" },
      );
};

export const listCompanies = async () => {
  const companies = await CompanyModel.find()
    .select(COMPANY_FIELDS)
    .sort({ name: 1 })
    .lean();
  return companies.map(toCompanyView);
};

export const getCompany = async (companyId: string) => {
  const company = await CompanyModel.findById(companyId)
    .select(COMPANY_FIELDS)
    .lean();
  if (!company) throw companyNotFound();
  return toCompanyView(company);
};

// The company and its system accounts and default taxes are created together.
export const createCompany = async (input: CreateCompanyInput) => {
  try {
    let companyId: Types.ObjectId | undefined;
    await mongoose.connection.transaction(async (session) => {
      const [company] = await CompanyModel.create([input], { session });
      if (!company) throw new Error("Company was not created");
      await ensureCompanyDefaults(company._id, session);
      companyId = company._id;
    });
    return getCompany(String(companyId));
  } catch (err) {
    throw companyConflict(err);
  }
};

export const updateCompany = async (
  companyId: string,
  input: UpdateCompanyInput,
) => {
  try {
    const company = await CompanyModel.findByIdAndUpdate(
      companyId,
      { $set: input },
      { returnDocument: "after", runValidators: true },
    )
      .select(COMPANY_FIELDS)
      .lean();
    if (!company) throw companyNotFound();
    return toCompanyView(company);
  } catch (err) {
    throw companyConflict(err);
  }
};

export const listBranches = async (companyId: string) => {
  if (!(await CompanyModel.exists({ _id: companyId }))) throw companyNotFound();
  const branches = await BranchModel.find({ companyId })
    .select(BRANCH_FIELDS)
    .sort({ code: 1 })
    .lean();
  return branches.map(toBranchView);
};

export const createBranch = async (
  companyId: string,
  input: CreateBranchInput,
) => {
  if (!(await CompanyModel.exists({ _id: companyId }))) throw companyNotFound();
  try {
    const branch = await BranchModel.create({ ...input, companyId });
    return toBranchView(branch.toObject());
  } catch (err) {
    throw branchConflict(err);
  }
};

export const getBranch = async (branchId: string) => {
  const branch = await BranchModel.findById(branchId)
    .select(BRANCH_FIELDS)
    .lean();
  if (!branch) throw branchNotFound();
  return toBranchView(branch);
};

export const updateBranch = async (
  branchId: string,
  input: UpdateBranchInput,
) => {
  try {
    const branch = await BranchModel.findByIdAndUpdate(
      branchId,
      { $set: input },
      { returnDocument: "after", runValidators: true },
    )
      .select(BRANCH_FIELDS)
      .lean();
    if (!branch) throw branchNotFound();
    return toBranchView(branch);
  } catch (err) {
    throw branchConflict(err);
  }
};
