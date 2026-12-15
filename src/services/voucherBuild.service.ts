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
import { CompanyModel } from "../models/company.model.ts";
import { ItemModel } from "../models/item.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { TaxModel } from "../models/tax.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatAmount, fromBase, RATE_SCALE, toBase } from "../utils/money.ts";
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
import { ensureSystemAccount } from "./companyDefaults.service.ts";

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
  baseNet: number;
  baseVat: number;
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
  exchangeRate: number;
};

export type PartyRef = {
  id: Types.ObjectId;
  name: string;
  creditLimit: number | null;
  currency: string | null;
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
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
  baseTotals: Totals;
  exchangeDifference: number;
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
  exchangeRate?: number;
};

export const INVOICE_FOR = { RV: "SI", PV: "PI" } as const;

export const invalid = (fields: FieldErrors) =>
  new ApiError(400, "VALIDATION_ERROR", "Request validation failed", fields);

export const key = (id: Types.ObjectId | string) => id.toString().toLowerCase();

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
    .select("type name isActive creditLimit currency")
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
      currency: party.currency ?? null,
    };
  }
  return null;
};

type Money = {
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
  foreign: boolean;
};

const resolveCurrency = (
  party: PartyRef | null,
  baseCurrency: string,
  exchangeRate: number | undefined,
  errors: FieldErrors,
): Money => {
  const currency = party?.currency ?? baseCurrency;
  if (currency === baseCurrency) {
    if (exchangeRate !== undefined && exchangeRate !== RATE_SCALE) {
      errors.exchangeRate = `This party uses ${baseCurrency}; leave the exchange rate empty`;
    }
    return {
      currency,
      baseCurrency,
      exchangeRate: RATE_SCALE,
      foreign: false,
    };
  }
  if (exchangeRate === undefined && party) {
    errors.exchangeRate = `Enter how many ${baseCurrency} equal 1 ${currency}`;
  }
  return {
    currency,
    baseCurrency,
    exchangeRate: exchangeRate ?? RATE_SCALE,
    foreign: true,
  };
};

const foreignSide = (
  rows: PostingRow[],
  partyId: Types.ObjectId,
  money: Money,
  amount: number,
) => {
  if (!money.foreign) return rows;
  return rows.map((row) =>
    row.partyId && key(row.partyId) === key(partyId)
      ? {
          ...row,
          currency: money.currency,
          foreignDebit: row.debit > 0 ? amount : 0,
          foreignCredit: row.credit > 0 ? amount : 0,
        }
      : row,
  );
};

const buildItemVoucher = async (
  ctx: BranchContext,
  input: ItemVoucherInput,
  baseCurrency: string,
): Promise<BuiltVoucher> => {
  const { companyId } = ctx;
  const errors: FieldErrors = {};
  const party = await loadParty(companyId, input.partyId, input.type, errors);
  const money = resolveCurrency(
    party,
    baseCurrency,
    input.exchangeRate,
    errors,
  );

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
    const rate = line.rate ?? fromBase(item.price, money.exchangeRate);
    const amounts = calculateLine({
      qty: line.qty,
      rate,
      discountPercent: line.discountPercent,
      taxRate: tax.rate,
    });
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
      ...amounts,
      baseNet: toBase(amounts.net, money.exchangeRate),
      baseVat: toBase(amounts.vat, money.exchangeRate),
    });
  });
  throwIfAny(errors);
  if (!party) throw invalid({ partyId: "Party not found" });

  const totals = sumLines(lines, input.roundOff);
  if (totals.total <= 0) {
    throw invalid({ lines: "The voucher total must be more than 0" });
  }

  const baseNet = lines.reduce((sum, line) => sum + line.baseNet, 0);
  const baseVat = lines.reduce((sum, line) => sum + line.baseVat, 0);
  const baseTotal = toBase(totals.total, money.exchangeRate);
  const baseDiscount = toBase(totals.discount, money.exchangeRate);
  const baseTotals: Totals = {
    amount: baseNet + baseDiscount,
    discount: baseDiscount,
    net: baseNet,
    vat: baseVat,
    roundOff: baseTotal - baseNet - baseVat,
    total: baseTotal,
  };

  const accounts = await loadSystemAccounts(
    companyId,
    ITEM_SYSTEM_ACCOUNTS(input.type),
  );
  const { rows } = balancedRows(
    foreignSide(
      itemVoucherRows(input.type, baseTotals, party.id, accounts),
      party.id,
      money,
      totals.total,
    ),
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
    currency: money.currency,
    baseCurrency,
    exchangeRate: money.exchangeRate,
    baseTotals,
    exchangeDifference: 0,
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
    _id: { $in: input.allocations.map((allocation) => allocation.invoiceId) },
    branchId: ctx.branchId,
    type: invoiceType,
  })
    .select("number status partyId exchangeRate")
    .lean();
  const invoiceById = new Map(
    invoices.map((invoice) => [key(invoice._id), invoice]),
  );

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
        exchangeRate: invoice.exchangeRate ?? RATE_SCALE,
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
  baseCurrency: string,
): Promise<BuiltVoucher> => {
  const { companyId } = ctx;
  const errors: FieldErrors = {};
  const party = await loadParty(companyId, input.partyId, input.type, errors);
  const money = resolveCurrency(
    party,
    baseCurrency,
    input.exchangeRate,
    errors,
  );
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
  const amount = input.amount;
  const cashBase = toBase(amount, money.exchangeRate);
  const allocated = allocations.reduce((sum, a) => sum + a.amount, 0);
  const partyBase =
    allocations.reduce((sum, a) => sum + toBase(a.amount, a.exchangeRate), 0) +
    toBase(amount - allocated, money.exchangeRate);
  const exchangeDifference =
    input.type === "RV" ? cashBase - partyBase : partyBase - cashBase;

  const accounts = await loadSystemAccounts(companyId, [
    partyKey,
    "EXCHANGE_DIFFERENCE",
  ]);
  if (exchangeDifference !== 0 && !accounts.has("EXCHANGE_DIFFERENCE")) {
    const id = await ensureSystemAccount(companyId, "EXCHANGE_DIFFERENCE");
    if (id) accounts.set("EXCHANGE_DIFFERENCE", id);
  }
  const { rows } = balancedRows(
    foreignSide(
      paymentVoucherRows(
        input.type,
        { cash: cashBase, party: partyBase },
        cashBank._id,
        party.id,
        accounts,
      ),
      party.id,
      money,
      amount,
    ),
  );
  const baseTotals: Totals = {
    amount: cashBase,
    discount: 0,
    net: cashBase,
    vat: 0,
    roundOff: 0,
    total: cashBase,
  };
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
    currency: money.currency,
    baseCurrency,
    exchangeRate: money.exchangeRate,
    baseTotals,
    exchangeDifference,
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
  baseCurrency: string,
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
  const totals: Totals = {
    amount: debit,
    discount: 0,
    net: debit,
    vat: 0,
    roundOff: 0,
    total: debit,
  };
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
    totals,
    currency: baseCurrency,
    baseCurrency,
    exchangeRate: RATE_SCALE,
    baseTotals: totals,
    exchangeDifference: 0,
    rows,
  };
};

export const buildVoucher = async (ctx: BranchContext, input: VoucherInput) => {
  const company = await CompanyModel.findById(ctx.companyId)
    .select("baseCurrency")
    .lean();
  const baseCurrency = company?.baseCurrency ?? "AED";
  if (input.type === "JV") {
    return buildJournalVoucher(ctx, input, baseCurrency);
  }
  if (input.type === "RV" || input.type === "PV") {
    return buildPaymentVoucher(ctx, input, baseCurrency);
  }
  return buildItemVoucher(ctx, input, baseCurrency);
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
      ...(voucher.exchangeRate === undefined
        ? {}
        : { exchangeRate: voucher.exchangeRate }),
      allocations:
        overrides.keepAllocations === false
          ? []
          : (voucher.allocations ?? []).map((allocation) => ({
              invoiceId: allocation.invoiceId.toString(),
              amount: allocation.amount,
            })),
    };
  }
  return {
    ...common,
    type: voucher.type as ItemVoucherType,
    partyId: String(voucher.partyId),
    roundOff: voucher.totals.roundOff,
    ...(voucher.exchangeRate === undefined
      ? {}
      : { exchangeRate: voucher.exchangeRate }),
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
  currency: built.currency,
  exchangeRate: built.exchangeRate,
  baseTotals: built.baseTotals,
  exchangeDifference: built.exchangeDifference,
});
