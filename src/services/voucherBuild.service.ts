import type { Types } from "mongoose";
import {
  PARTY_TYPE_FOR,
  type ItemVoucherType,
  type VoucherType,
} from "../config/voucherTypes.ts";
import {
  AccountModel,
  type SystemAccountKey,
} from "../models/account.model.ts";
import { ItemModel } from "../models/item.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { TaxModel } from "../models/tax.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatAmount } from "../utils/money.ts";
import type {
  ItemVoucherInput,
  JournalVoucherInput,
  PaymentVoucherInput,
  VoucherInput,
} from "../validators/voucher.validator.ts";
import {
  balancedRows,
  calculateLine,
  ITEM_SYSTEM_ACCOUNTS,
  itemVoucherRows,
  type LineAmounts,
  paymentVoucherRows,
  type PostingRow,
  sumLines,
  type Totals,
} from "./posting.service.ts";

export type FieldErrors = Record<string, string>;

export type LineDoc = LineAmounts & {
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: string;
  description: string;
  qty: number;
  rate: number;
  discountPercent: number;
  taxId: Types.ObjectId;
  taxCode: string;
  taxRate: number;
};

export type EntryDoc = {
  accountId: Types.ObjectId;
  partyId: Types.ObjectId | null;
  description: string;
  debit: number;
  credit: number;
};

export type AllocationDoc = {
  invoiceId: Types.ObjectId;
  invoiceNumber: string;
  amount: number;
};

export type PartyRef = {
  id: Types.ObjectId;
  name: string;
  creditLimit: number | null;
};

export type BuiltVoucher = {
  type: VoucherType;
  date: Date;
  reference: string;
  narration: string;
  party: PartyRef | null;
  partyAccountId: Types.ObjectId | null;
  cashBankAccountId: Types.ObjectId | null;
  lines: LineDoc[];
  entries: EntryDoc[];
  allocations: AllocationDoc[];
  totals: Totals;
  rows: PostingRow[];
};

export type StoredVoucher = {
  type: VoucherType;
  date: Date;
  reference: string;
  narration: string;
  partyId?: Types.ObjectId | null;
  cashBankAccountId?: Types.ObjectId | null;
  lines: LineDoc[];
  entries: (Omit<EntryDoc, "partyId"> & { partyId?: Types.ObjectId | null })[];
  allocations?: AllocationDoc[];
  totals: Totals;
};

export const INVOICE_FOR = { RV: "SI", PV: "PI" } as const;

export const invalid = (fields: FieldErrors) =>
  new ApiError(400, "VALIDATION_ERROR", "Request validation failed", fields);

export const key = (id: Types.ObjectId | string) =>
  id.toString().toLowerCase();

const throwIfAny = (errors: FieldErrors) => {
  if (Object.keys(errors).length > 0) throw invalid(errors);
};

const loadSystemAccounts = async (
  companyId: string,
  keys: SystemAccountKey[],
) => {
  const accounts = await AccountModel.find({
    companyId,
    systemKey: { $in: keys },
  })
    .select("systemKey")
    .lean();
  const map = new Map<SystemAccountKey, Types.ObjectId>();
  for (const account of accounts) {
    if (account.systemKey) {
      map.set(account.systemKey as SystemAccountKey, account._id);
    }
  }
  return map;
};

const loadParty = async (
  companyId: string,
  partyId: string,
  type: keyof typeof PARTY_TYPE_FOR,
  errors: FieldErrors,
): Promise<PartyRef | null> => {
  const party = await PartyModel.findOne({ _id: partyId, companyId })
    .select("type name isActive creditLimit")
    .lean();
  const expected = PARTY_TYPE_FOR[type];
  if (!party) errors.partyId = "Party not found";
  else if (party.type !== expected) errors.partyId = `Choose a ${expected}`;
  else if (!party.isActive) errors.partyId = "Party is inactive";
  else {
    return {
      id: party._id,
      name: party.name,
      creditLimit: party.creditLimit ?? null,
    };
  }
  return null;
};

const buildItemVoucher = async (
  ctx: BranchContext,
  input: ItemVoucherInput,
): Promise<BuiltVoucher> => {
  const { companyId } = ctx;
  const errors: FieldErrors = {};
  const party = await loadParty(companyId, input.partyId, input.type, errors);

  const items = await ItemModel.find({
    _id: { $in: input.lines.map((line) => line.itemId) },
    companyId,
  })
    .select("code name price taxId isActive")
    .lean();
  const itemById = new Map(items.map((item) => [key(item._id), item]));

  const taxIds = input.lines.flatMap((line) => {
    const taxId = line.taxId ?? itemById.get(key(line.itemId))?.taxId;
    return taxId ? [taxId] : [];
  });
  const taxes = await TaxModel.find({ _id: { $in: taxIds }, companyId })
    .select("code rate isActive")
    .lean();
  const taxById = new Map(taxes.map((tax) => [key(tax._id), tax]));

  const lines: LineDoc[] = [];
  input.lines.forEach((line, i) => {
    const item = itemById.get(key(line.itemId));
    if (!item || !item.isActive) {
      errors[`lines.${i}.itemId`] = item
        ? "Item is inactive"
        : "Item not found";
      return;
    }
    const tax = taxById.get(key(line.taxId ?? item.taxId));
    if (!tax || !tax.isActive) {
      errors[`lines.${i}.taxId`] = tax ? "Tax is inactive" : "Tax not found";
      return;
    }
    const rate = line.rate ?? item.price;
    lines.push({
      itemId: item._id,
      itemCode: item.code,
      itemName: item.name,
      description: line.description,
      qty: line.qty,
      rate,
      discountPercent: line.discountPercent,
      taxId: tax._id,
      taxCode: tax.code,
      taxRate: tax.rate,
      ...calculateLine({
        qty: line.qty,
        rate,
        discountPercent: line.discountPercent,
        taxRate: tax.rate,
      }),
    });
  });
  throwIfAny(errors);
  if (!party) throw invalid({ partyId: "Party not found" });

  const totals = sumLines(lines, input.roundOff);
  if (totals.total <= 0) {
    throw invalid({ lines: "The voucher total must be more than 0" });
  }

  const accounts = await loadSystemAccounts(
    companyId,
    ITEM_SYSTEM_ACCOUNTS(input.type),
  );
  const { rows } = balancedRows(
    itemVoucherRows(input.type, totals, party.id, accounts),
  );
  return {
    type: input.type,
    date: input.date,
    reference: input.reference,
    narration: input.narration,
    party,
    partyAccountId: rows[0]?.accountId ?? null,
    cashBankAccountId: null,
    lines,
    entries: [],
    allocations: [],
    totals,
    rows,
  };
};

const buildAllocations = async (
  ctx: BranchContext,
  input: PaymentVoucherInput,
  partyId: Types.ObjectId | null,
  errors: FieldErrors,
): Promise<AllocationDoc[]> => {
  if (input.allocations.length === 0) return [];
  const invoiceType = INVOICE_FOR[input.type];
  const invoices = await VoucherModel.find({
    _id: { $in: input.allocations.map((a) => a.invoiceId) },
    branchId: ctx.branchId,
    type: invoiceType,
  })
    .select("number status partyId")
    .lean();
  const invoiceById = new Map(invoices.map((inv) => [key(inv._id), inv]));

  const allocations: AllocationDoc[] = [];
  input.allocations.forEach((allocation, i) => {
    const invoice = invoiceById.get(key(allocation.invoiceId));
    const path = `allocations.${i}.invoiceId`;
    if (!invoice) {
      errors[path] = `${invoiceType} invoice not found in this branch`;
    } else if (invoice.status !== "posted" || !invoice.number) {
      errors[path] = `${invoice.number ?? "This invoice"} is not posted`;
    } else if (partyId && key(invoice.partyId ?? "") !== key(partyId)) {
      errors[path] = `${invoice.number} belongs to another party`;
    } else {
      allocations.push({
        invoiceId: invoice._id,
        invoiceNumber: invoice.number,
        amount: allocation.amount,
      });
    }
  });

  const allocated = input.allocations.reduce((sum, a) => sum + a.amount, 0);
  if (allocated > input.amount) {
    errors.allocations = `Allocated ${formatAmount(allocated)} is more than the amount ${formatAmount(input.amount)}`;
  }
  return allocations;
};

const buildPaymentVoucher = async (
  ctx: BranchContext,
  input: PaymentVoucherInput,
): Promise<BuiltVoucher> => {
  const { companyId } = ctx;
  const errors: FieldErrors = {};
  const party = await loadParty(companyId, input.partyId, input.type, errors);
  const cashBank = await AccountModel.findOne({
    _id: input.cashBankAccountId,
    companyId,
  })
    .select("isCashBank isActive")
    .lean();
  if (!cashBank || !cashBank.isCashBank) {
    errors.cashBankAccountId = "Choose a cash or bank account";
  } else if (!cashBank.isActive) {
    errors.cashBankAccountId = "Account is inactive";
  }
  const allocations = await buildAllocations(
    ctx,
    input,
    party?.id ?? null,
    errors,
  );
  throwIfAny(errors);
  if (!party || !cashBank) throw invalid({ partyId: "Party not found" });

  const partyKey: SystemAccountKey =
    input.type === "RV" ? "CUSTOMERS" : "SUPPLIERS";
  const accounts = await loadSystemAccounts(companyId, [partyKey]);
  const { rows } = balancedRows(
    paymentVoucherRows(
      input.type,
      input.amount,
      cashBank._id,
      party.id,
      accounts,
    ),
  );
  const amount = input.amount;
  return {
    type: input.type,
    date: input.date,
    reference: input.reference,
    narration: input.narration,
    party,
    partyAccountId: accounts.get(partyKey) ?? null,
    cashBankAccountId: cashBank._id,
    lines: [],
    entries: [],
    allocations,
    totals: {
      amount,
      discount: 0,
      net: amount,
      vat: 0,
      roundOff: 0,
      total: amount,
    },
    rows,
  };
};

const CONTROL_PARTY_TYPE: Partial<
  Record<SystemAccountKey, "customer" | "supplier">
> = {
  CUSTOMERS: "customer",
  SUPPLIERS: "supplier",
};

const buildJournalVoucher = async (
  ctx: BranchContext,
  input: JournalVoucherInput,
): Promise<BuiltVoucher> => {
  const { companyId } = ctx;
  const errors: FieldErrors = {};
  const accounts = await AccountModel.find({
    _id: { $in: input.entries.map((entry) => entry.accountId) },
    companyId,
  })
    .select("systemKey isActive")
    .lean();
  const parties = await PartyModel.find({
    _id: {
      $in: input.entries.flatMap((entry) =>
        entry.partyId ? [entry.partyId] : [],
      ),
    },
    companyId,
  })
    .select("type isActive")
    .lean();
  const accountById = new Map(
    accounts.map((account) => [key(account._id), account]),
  );
  const partyById = new Map(parties.map((party) => [key(party._id), party]));

  const entries: EntryDoc[] = [];
  input.entries.forEach((entry, i) => {
    const account = accountById.get(key(entry.accountId));
    if (!account || !account.isActive) {
      errors[`entries.${i}.accountId`] = account
        ? "Account is inactive"
        : "Account not found";
      return;
    }
    const partyType = account.systemKey
      ? CONTROL_PARTY_TYPE[account.systemKey as SystemAccountKey]
      : undefined;
    const party = entry.partyId ? partyById.get(key(entry.partyId)) : undefined;

    if (!partyType) {
      if (entry.partyId) {
        errors[`entries.${i}.partyId`] =
          "Only Customers or Suppliers rows take a party";
        return;
      }
    } else if (!entry.partyId) {
      errors[`entries.${i}.partyId`] = `Choose a ${partyType} for this row`;
      return;
    } else if (!party || party.type !== partyType) {
      errors[`entries.${i}.partyId`] = `Choose a ${partyType}`;
      return;
    } else if (!party.isActive) {
      errors[`entries.${i}.partyId`] = "Party is inactive";
      return;
    }

    entries.push({
      accountId: account._id,
      partyId: party?._id ?? null,
      description: entry.description,
      debit: entry.debit,
      credit: entry.credit,
    });
  });
  throwIfAny(errors);

  const { rows, debit } = balancedRows(
    entries.map(({ accountId, partyId, debit, credit }) => ({
      accountId,
      partyId,
      debit,
      credit,
    })),
  );
  return {
    type: "JV",
    date: input.date,
    reference: input.reference,
    narration: input.narration,
    party: null,
    partyAccountId: null,
    cashBankAccountId: null,
    lines: [],
    entries,
    allocations: [],
    totals: {
      amount: debit,
      discount: 0,
      net: debit,
      vat: 0,
      roundOff: 0,
      total: debit,
    },
    rows,
  };
};

export const buildVoucher = (ctx: BranchContext, input: VoucherInput) => {
  if (input.type === "JV") return buildJournalVoucher(ctx, input);
  if (input.type === "RV" || input.type === "PV") {
    return buildPaymentVoucher(ctx, input);
  }
  return buildItemVoucher(ctx, input);
};

export const storedToInput = (
  voucher: StoredVoucher,
  overrides: { date?: Date; keepAllocations?: boolean } = {},
): VoucherInput => {
  const common = {
    date: overrides.date ?? voucher.date,
    reference: voucher.reference,
    narration: voucher.narration,
    post: false,
  };
  if (voucher.type === "JV") {
    return {
      ...common,
      type: "JV",
      entries: voucher.entries.map((entry) => ({
        accountId: entry.accountId.toString(),
        partyId: entry.partyId ? entry.partyId.toString() : null,
        description: entry.description,
        debit: entry.debit,
        credit: entry.credit,
      })),
    };
  }
  if (voucher.type === "RV" || voucher.type === "PV") {
    return {
      ...common,
      type: voucher.type,
      partyId: String(voucher.partyId),
      cashBankAccountId: String(voucher.cashBankAccountId),
      amount: voucher.totals.total,
      allocations:
        overrides.keepAllocations === false
          ? []
          : (voucher.allocations ?? []).map((a) => ({
              invoiceId: a.invoiceId.toString(),
              amount: a.amount,
            })),
    };
  }
  return {
    ...common,
    type: voucher.type as ItemVoucherType,
    partyId: String(voucher.partyId),
    roundOff: voucher.totals.roundOff,
    lines: voucher.lines.map((line) => ({
      itemId: line.itemId.toString(),
      description: line.description,
      qty: line.qty,
      rate: line.rate,
      discountPercent: line.discountPercent,
      taxId: line.taxId.toString(),
    })),
  };
};

export const voucherFields = (built: BuiltVoucher) => ({
  date: built.date,
  partyId: built.party?.id ?? null,
  cashBankAccountId: built.cashBankAccountId,
  reference: built.reference,
  narration: built.narration,
  lines: built.lines,
  entries: built.entries,
  allocations: built.allocations,
  totals: built.totals,
});
