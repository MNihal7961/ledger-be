import type { ClientSession, Types } from "mongoose";
import {
  type AccountGroup,
  AccountModel,
  type SystemAccountKey,
} from "../models/account.model.ts";
import { TaxModel } from "../models/tax.model.ts";

const SYSTEM_ACCOUNTS: {
  systemKey: SystemAccountKey;
  code: string;
  name: string;
  group: AccountGroup;
  isCashBank?: boolean;
}[] = [
  {
    systemKey: "CASH",
    code: "1000",
    name: "Cash",
    group: "asset",
    isCashBank: true,
  },
  {
    systemKey: "BANK",
    code: "1010",
    name: "Bank",
    group: "asset",
    isCashBank: true,
  },
  { systemKey: "CUSTOMERS", code: "1100", name: "Customers", group: "asset" },
  { systemKey: "VAT_INPUT", code: "1200", name: "VAT Input", group: "asset" },
  {
    systemKey: "SUPPLIERS",
    code: "2000",
    name: "Suppliers",
    group: "liability",
  },
  {
    systemKey: "VAT_OUTPUT",
    code: "2100",
    name: "VAT Output",
    group: "liability",
  },
  { systemKey: "CAPITAL", code: "3000", name: "Capital", group: "equity" },
  { systemKey: "SALES", code: "4000", name: "Sales", group: "income" },
  {
    systemKey: "SALES_RETURNS",
    code: "4100",
    name: "Sales Returns",
    group: "income",
  },
  { systemKey: "PURCHASES", code: "5000", name: "Purchases", group: "expense" },
  {
    systemKey: "PURCHASE_RETURNS",
    code: "5100",
    name: "Purchase Returns",
    group: "expense",
  },
  {
    systemKey: "DISCOUNT_ALLOWED",
    code: "5200",
    name: "Discount Allowed",
    group: "expense",
  },
  {
    systemKey: "EXCHANGE_DIFFERENCE",
    code: "5800",
    name: "Exchange Gain/Loss",
    group: "expense",
  },
  { systemKey: "ROUND_OFF", code: "5900", name: "Round Off", group: "expense" },
];

const DEFAULT_TAXES = [
  { code: "VAT5", name: "VAT 5%", rate: 5 },
  { code: "VAT0", name: "VAT 0%", rate: 0 },
];

// Idempotent: creates whichever system accounts and default taxes the company is missing.
export const ensureCompanyDefaults = async (
  companyId: Types.ObjectId,
  session?: ClientSession,
) => {
  const options = session ? { session } : {};
  await AccountModel.bulkWrite(
    SYSTEM_ACCOUNTS.map(({ systemKey, code, name, group, isCashBank }) => ({
      updateOne: {
        filter: { companyId, systemKey },
        update: {
          $setOnInsert: { code, name, group, isCashBank: isCashBank ?? false },
        },
        upsert: true,
      },
    })),
    options,
  );
  await TaxModel.bulkWrite(
    DEFAULT_TAXES.map(({ code, name, rate }) => ({
      updateOne: {
        filter: { companyId, code },
        update: { $setOnInsert: { name, rate } },
        upsert: true,
      },
    })),
    options,
  );
};

export const ensureSystemAccount = async (
  companyId: Types.ObjectId | string,
  key: SystemAccountKey,
) => {
  const spec = SYSTEM_ACCOUNTS.find((account) => account.systemKey === key);
  if (!spec) return null;
  try {
    const account = await AccountModel.findOneAndUpdate(
      { companyId, systemKey: key },
      {
        $setOnInsert: {
          code: spec.code,
          name: spec.name,
          group: spec.group,
          isCashBank: spec.isCashBank ?? false,
        },
      },
      { upsert: true, returnDocument: "after" },
    )
      .select("_id")
      .lean();
    return account?._id ?? null;
  } catch {
    return null;
  }
};
