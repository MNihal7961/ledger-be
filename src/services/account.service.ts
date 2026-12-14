import type { Types } from "mongoose";
import {
  type Account,
  type AccountGroup,
  AccountModel,
} from "../models/account.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { escapeRegex, toConflict } from "../utils/mongo.ts";
import type {
  CreateAccountInput,
  ListAccountsQuery,
  UpdateAccountInput,
} from "../validators/account.validator.ts";

const ACCOUNT_FIELDS =
  "code name group systemKey isCashBank description isActive createdAt updatedAt";

export const NORMAL_BALANCE: Record<AccountGroup, "debit" | "credit"> = {
  asset: "debit",
  expense: "debit",
  liability: "credit",
  equity: "credit",
  income: "credit",
};

const toAccountView = (account: Account & { _id: Types.ObjectId }) => ({
  id: account._id.toString(),
  code: account.code,
  name: account.name,
  group: account.group,
  normalBalance: NORMAL_BALANCE[account.group],
  systemKey: account.systemKey ?? null,
  isSystem: account.systemKey != null,
  isCashBank: account.isCashBank,
  description: account.description,
  isActive: account.isActive,
  createdAt: account.createdAt,
  updatedAt: account.updatedAt,
});

const conflicts = {
  code: {
    code: "ACCOUNT_CODE_TAKEN",
    message: "Account code is already in use",
  },
  name: {
    code: "ACCOUNT_NAME_TAKEN",
    message: "Account name is already in use",
  },
};

const accountNotFound = () =>
  new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found");

const systemLocked = (message: string, field: string) =>
  new ApiError(400, "ACCOUNT_SYSTEM_LOCKED", message, { [field]: message });

export const listAccounts = async (
  companyId: string,
  { group, isActive, isCashBank, search }: ListAccountsQuery,
) => {
  const filter: Record<string, unknown> = { companyId };
  if (group) filter.group = group;
  if (isActive !== undefined) filter.isActive = isActive;
  if (isCashBank !== undefined) filter.isCashBank = isCashBank;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ code: pattern }, { name: pattern }];
  }

  const accounts = await AccountModel.find(filter)
    .select(ACCOUNT_FIELDS)
    .sort({ code: 1 })
    .lean();
  return accounts.map(toAccountView);
};

export const getAccount = async (companyId: string, accountId: string) => {
  const account = await AccountModel.findOne({ _id: accountId, companyId })
    .select(ACCOUNT_FIELDS)
    .lean();
  if (!account) throw accountNotFound();
  return toAccountView(account);
};

export const createAccount = async (
  companyId: string,
  input: CreateAccountInput,
) => {
  try {
    const account = await AccountModel.create({ ...input, companyId });
    return toAccountView(account.toObject());
  } catch (err) {
    throw toConflict(err, conflicts);
  }
};

// System accounts (Cash, Sales, VAT Output, …) can be renamed but keep their group,
// cash/bank flag and active status, because the posting rules depend on them.
export const updateAccount = async (
  companyId: string,
  accountId: string,
  input: UpdateAccountInput,
) => {
  const account = await AccountModel.findOne({ _id: accountId, companyId })
    .select("systemKey group isCashBank")
    .lean();
  if (!account) throw accountNotFound();

  if (account.systemKey) {
    if (input.group !== undefined && input.group !== account.group) {
      throw systemLocked("A system account's group can't change", "group");
    }
    if (
      input.isCashBank !== undefined &&
      input.isCashBank !== account.isCashBank
    ) {
      throw systemLocked(
        "A system account's cash/bank flag can't change",
        "isCashBank",
      );
    }
    if (input.isActive === false) {
      throw systemLocked("A system account can't be deactivated", "isActive");
    }
  }

  const group = input.group ?? account.group;
  const isCashBank = input.isCashBank ?? account.isCashBank;
  if (isCashBank && group !== "asset") {
    throw new ApiError(400, "VALIDATION_ERROR", "Request validation failed", {
      isCashBank: "Only asset accounts can be cash or bank accounts",
    });
  }

  try {
    await AccountModel.updateOne(
      { _id: accountId, companyId },
      { $set: input },
      { runValidators: true },
    );
  } catch (err) {
    throw toConflict(err, conflicts);
  }
  return getAccount(companyId, accountId);
};
