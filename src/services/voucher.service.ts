import mongoose, { type ClientSession, Types } from "mongoose";
import {
  PARTY_TYPE_FOR,
  VOUCHER_TYPES,
  type ItemVoucherType,
  type VoucherType,
} from "../config/voucherTypes.ts";
import {
  AccountModel,
  type SystemAccountKey,
} from "../models/account.model.ts";
import { FinancialYearModel } from "../models/financialYear.model.ts";
import { ItemModel } from "../models/item.model.ts";
import { LedgerEntryModel } from "../models/ledgerEntry.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { TaxModel } from "../models/tax.model.ts";
import { UserModel } from "../models/user.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount } from "../utils/money.ts";
import type {
  ItemVoucherInput,
  JournalVoucherInput,
  PaymentVoucherInput,
  VoucherInput,
} from "../validators/voucher.validator.ts";
import { writeLedgerRows } from "./ledger.service.ts";
import {
  ensureCounter,
  previewNextNumber,
  type NumberingScope,
  takeNextNumber,
} from "./numbering.service.ts";
import {
  assertDateOpen,
  checkDate,
  findFinancialYearForDate,
} from "./period.service.ts";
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

type FieldErrors = Record<string, string>;

type LineDoc = LineAmounts & {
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

type EntryDoc = {
  accountId: Types.ObjectId;
  partyId: Types.ObjectId | null;
  description: string;
  debit: number;
  credit: number;
};

type PartyRef = {
  id: Types.ObjectId;
  name: string;
  creditLimit: number | null;
};

type BuiltVoucher = {
  type: VoucherType;
  date: Date;
  reference: string;
  narration: string;
  party: PartyRef | null;
  partyAccountId: Types.ObjectId | null;
  cashBankAccountId: Types.ObjectId | null;
  lines: LineDoc[];
  entries: EntryDoc[];
  totals: Totals;
  rows: PostingRow[];
};

type StoredVoucher = {
  type: VoucherType;
  date: Date;
  reference: string;
  narration: string;
  partyId?: Types.ObjectId | null;
  cashBankAccountId?: Types.ObjectId | null;
  lines: LineDoc[];
  entries: (Omit<EntryDoc, "partyId"> & { partyId?: Types.ObjectId | null })[];
  totals: Totals;
};

const invalid = (fields: FieldErrors) =>
  new ApiError(400, "VALIDATION_ERROR", "Request validation failed", fields);

const voucherNotFound = () =>
  new ApiError(404, "VOUCHER_NOT_FOUND", "Voucher not found");

const notDraft = () =>
  new ApiError(409, "VOUCHER_NOT_DRAFT", "Only a draft voucher can be posted");

const key = (id: Types.ObjectId | string) => id.toString().toLowerCase();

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
  companyId: string,
  input: ItemVoucherInput,
): Promise<BuiltVoucher> => {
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
    totals,
    rows,
  };
};

const buildPaymentVoucher = async (
  companyId: string,
  input: PaymentVoucherInput,
): Promise<BuiltVoucher> => {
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
  companyId: string,
  input: JournalVoucherInput,
): Promise<BuiltVoucher> => {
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

const buildVoucher = (companyId: string, input: VoucherInput) => {
  if (input.type === "JV") return buildJournalVoucher(companyId, input);
  if (input.type === "RV" || input.type === "PV") {
    return buildPaymentVoucher(companyId, input);
  }
  return buildItemVoucher(companyId, input);
};

const storedToInput = (voucher: StoredVoucher): VoucherInput => {
  const common = {
    date: voucher.date,
    reference: voucher.reference,
    narration: voucher.narration,
    post: true,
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

const creditLimitStatus = async (
  companyId: string,
  built: BuiltVoucher,
  session?: ClientSession,
) => {
  const limit = built.party?.creditLimit;
  if (built.type !== "SI" || limit == null || !built.party) return null;
  if (!built.partyAccountId) return null;

  const [result] = await LedgerEntryModel.aggregate<{ balance: number }>([
    {
      $match: {
        companyId: new Types.ObjectId(companyId),
        partyId: built.party.id,
        accountId: built.partyAccountId,
      },
    },
    {
      $group: {
        _id: null,
        balance: { $sum: { $subtract: ["$debit", "$credit"] } },
      },
    },
  ]).session(session ?? null);

  const balance = result?.balance ?? 0;
  const afterVoucher = balance + built.totals.total;
  return { limit, balance, afterVoucher, exceeded: afterVoucher > limit };
};

const assertCreditLimit = async (
  companyId: string,
  built: BuiltVoucher,
  session: ClientSession,
) => {
  const status = await creditLimitStatus(companyId, built, session);
  if (status?.exceeded) {
    const message = `This invoice takes ${built.party?.name ?? "the customer"} to ${formatAmount(status.afterVoucher)}, over the credit limit of ${formatAmount(status.limit)}`;
    throw new ApiError(409, "CREDIT_LIMIT_EXCEEDED", message, {
      partyId: message,
    });
  }
};

const voucherFields = (built: BuiltVoucher) => ({
  date: built.date,
  partyId: built.party?.id ?? null,
  cashBankAccountId: built.cashBankAccountId,
  reference: built.reference,
  narration: built.narration,
  lines: built.lines,
  entries: built.entries,
  totals: built.totals,
});

const commitPosting = async (
  ctx: BranchContext,
  userId: string,
  built: BuiltVoucher,
  draftId?: Types.ObjectId,
) => {
  const year = await findFinancialYearForDate(ctx.companyId, built.date);
  const scope: NumberingScope = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    branchCode: ctx.branchCode,
    type: built.type,
    financialYearId: year.id,
    financialYearCode: year.code,
  };
  await ensureCounter(scope);

  const voucherId = draftId ?? new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    await assertDateOpen(ctx.companyId, built.date, session);
    await assertCreditLimit(ctx.companyId, built, session);
    const { number } = await takeNextNumber(scope, session);

    const posted = {
      ...voucherFields(built),
      number,
      status: "posted" as const,
      financialYearId: year.id,
      postedBy: new Types.ObjectId(userId),
      postedAt: new Date(),
      updatedBy: new Types.ObjectId(userId),
    };
    if (draftId) {
      const result = await VoucherModel.updateOne(
        { _id: draftId, branchId: ctx.branchId, status: "draft" },
        { $set: posted },
        { session },
      );
      if (result.matchedCount === 0) throw notDraft();
    } else {
      await VoucherModel.create(
        [
          {
            _id: voucherId,
            companyId: ctx.companyId,
            branchId: ctx.branchId,
            type: built.type,
            createdBy: userId,
            ...posted,
          },
        ],
        { session },
      );
    }

    await writeLedgerRows(
      {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        financialYearId: year.id,
        voucherId,
        voucherNumber: number,
        voucherType: built.type,
        date: built.date,
        narration: built.narration,
      },
      built.rows,
      session,
    );
  });
  return voucherId;
};

type NamedRef = { id: string; code: string; name: string };

const compact = <T>(values: (T | null | undefined)[]) =>
  values.filter((value): value is T => value != null);

const loadNames = async (
  accountIds: Types.ObjectId[],
  partyIds: Types.ObjectId[],
  userIds: Types.ObjectId[],
) => {
  const [accounts, parties, users] = await Promise.all([
    AccountModel.find({ _id: { $in: accountIds } })
      .select("code name")
      .lean(),
    PartyModel.find({ _id: { $in: partyIds } })
      .select("code name")
      .lean(),
    UserModel.find({ _id: { $in: userIds } })
      .select("name")
      .lean(),
  ]);
  const named = (doc: {
    _id: Types.ObjectId;
    code: string;
    name: string;
  }): NamedRef => ({ id: doc._id.toString(), code: doc.code, name: doc.name });
  return {
    account: new Map(accounts.map((a) => [key(a._id), named(a)])),
    party: new Map(parties.map((p) => [key(p._id), named(p)])),
    user: new Map(
      users.map((u) => [key(u._id), { id: u._id.toString(), name: u.name }]),
    ),
  };
};

type VoucherView = {
  id: string | null;
  type: VoucherType;
  number: string | null;
  status: string;
  date: Date;
  financialYearCode: string | null;
  partyId: Types.ObjectId | null;
  cashBankAccountId: Types.ObjectId | null;
  reference: string;
  narration: string;
  lines: LineDoc[];
  entries: EntryDoc[];
  totals: Totals;
  version: number;
  createdBy: Types.ObjectId | null;
  postedBy: Types.ObjectId | null;
  postedAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

const formatTotals = (totals: Totals) => ({
  amount: formatAmount(totals.amount),
  discount: formatAmount(totals.discount),
  net: formatAmount(totals.net),
  vat: formatAmount(totals.vat),
  roundOff: formatAmount(totals.roundOff),
  total: formatAmount(totals.total),
});

const describeVoucher = async (voucher: VoucherView, rows: PostingRow[]) => {
  const names = await loadNames(
    compact([
      voucher.cashBankAccountId,
      ...voucher.entries.map((e) => e.accountId),
      ...rows.map((r) => r.accountId),
    ]),
    compact([
      voucher.partyId,
      ...voucher.entries.map((e) => e.partyId),
      ...rows.map((r) => r.partyId),
    ]),
    compact([voucher.createdBy, voucher.postedBy]),
  );
  const ref = <T>(map: Map<string, T>, id: Types.ObjectId | null) =>
    id ? (map.get(key(id)) ?? null) : null;

  return {
    id: voucher.id,
    number: voucher.number,
    type: voucher.type,
    typeName: VOUCHER_TYPES[voucher.type],
    status: voucher.status,
    date: formatDateOnly(voucher.date),
    financialYear: voucher.financialYearCode,
    party: ref(names.party, voucher.partyId),
    cashBankAccount: ref(names.account, voucher.cashBankAccountId),
    reference: voucher.reference,
    narration: voucher.narration,
    lines: voucher.lines.map((line) => ({
      itemId: line.itemId.toString(),
      itemCode: line.itemCode,
      itemName: line.itemName,
      description: line.description,
      qty: line.qty,
      rate: formatAmount(line.rate),
      discountPercent: line.discountPercent,
      taxId: line.taxId.toString(),
      taxCode: line.taxCode,
      taxRate: line.taxRate,
      amount: formatAmount(line.amount),
      discount: formatAmount(line.discount),
      net: formatAmount(line.net),
      vat: formatAmount(line.vat),
      total: formatAmount(line.total),
    })),
    entries: voucher.entries.map((entry) => ({
      account: ref(names.account, entry.accountId),
      party: ref(names.party, entry.partyId),
      description: entry.description,
      debit: formatAmount(entry.debit),
      credit: formatAmount(entry.credit),
    })),
    totals: formatTotals(voucher.totals),
    ledger: {
      rows: rows.map((row) => ({
        account: ref(names.account, row.accountId),
        party: ref(names.party, row.partyId),
        debit: formatAmount(row.debit),
        credit: formatAmount(row.credit),
      })),
      totalDebit: formatAmount(rows.reduce((sum, row) => sum + row.debit, 0)),
      totalCredit: formatAmount(rows.reduce((sum, row) => sum + row.credit, 0)),
    },
    version: voucher.version,
    createdBy: ref(names.user, voucher.createdBy),
    postedBy: ref(names.user, voucher.postedBy),
    postedAt: voucher.postedAt,
    createdAt: voucher.createdAt,
    updatedAt: voucher.updatedAt,
  };
};

export const getVoucher = async (
  ctx: BranchContext,
  voucherId: string | Types.ObjectId,
) => {
  const voucher = await VoucherModel.findOne({
    _id: voucherId,
    branchId: ctx.branchId,
  }).lean();
  if (!voucher) throw voucherNotFound();

  const rows = await LedgerEntryModel.find({ voucherId: voucher._id })
    .select("accountId partyId debit credit")
    .sort({ _id: 1 })
    .lean();
  const year = voucher.financialYearId
    ? await FinancialYearModel.findById(voucher.financialYearId)
        .select("code")
        .lean()
    : null;

  return describeVoucher(
    {
      id: voucher._id.toString(),
      type: voucher.type,
      number: voucher.number ?? null,
      status: voucher.status,
      date: voucher.date,
      financialYearCode: year?.code ?? null,
      partyId: voucher.partyId ?? null,
      cashBankAccountId: voucher.cashBankAccountId ?? null,
      reference: voucher.reference,
      narration: voucher.narration,
      lines: voucher.lines,
      entries: voucher.entries.map((entry) => ({
        ...entry,
        partyId: entry.partyId ?? null,
      })),
      totals: voucher.totals,
      version: voucher.version,
      createdBy: voucher.createdBy,
      postedBy: voucher.postedBy ?? null,
      postedAt: voucher.postedAt ?? null,
      createdAt: voucher.createdAt,
      updatedAt: voucher.updatedAt,
    },
    rows.map((row) => ({ ...row, partyId: row.partyId ?? null })),
  );
};

export const previewVoucher = async (
  ctx: BranchContext,
  input: VoucherInput,
) => {
  const built = await buildVoucher(ctx.companyId, input);
  const period = await checkDate(ctx.companyId, built.date);
  const creditLimit = await creditLimitStatus(ctx.companyId, built);
  const numberPreview = period.financialYear
    ? (await previewNextNumber(ctx, built.type, built.date)).nextNumber
    : null;

  return {
    voucher: await describeVoucher(
      {
        id: null,
        type: built.type,
        number: null,
        status: "preview",
        date: built.date,
        financialYearCode: period.financialYear?.code ?? null,
        partyId: built.party?.id ?? null,
        cashBankAccountId: built.cashBankAccountId,
        reference: built.reference,
        narration: built.narration,
        lines: built.lines,
        entries: built.entries,
        totals: built.totals,
        version: 1,
        createdBy: null,
        postedBy: null,
        postedAt: null,
        createdAt: null,
        updatedAt: null,
      },
      built.rows,
    ),
    numberPreview,
    period: {
      postingAllowed: period.postingAllowed,
      reason: period.reason,
      message: period.message,
    },
    creditLimit: creditLimit && {
      limit: formatAmount(creditLimit.limit),
      balance: formatAmount(creditLimit.balance),
      afterVoucher: formatAmount(creditLimit.afterVoucher),
      exceeded: creditLimit.exceeded,
    },
  };
};

export const createVoucher = async (
  ctx: BranchContext,
  userId: string,
  input: VoucherInput,
) => {
  const built = await buildVoucher(ctx.companyId, input);
  if (input.post) {
    return getVoucher(ctx, await commitPosting(ctx, userId, built));
  }
  const draft = await VoucherModel.create({
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    type: built.type,
    status: "draft",
    ...voucherFields(built),
    createdBy: userId,
    updatedBy: userId,
  });
  return getVoucher(ctx, draft._id);
};

export const postVoucher = async (
  ctx: BranchContext,
  userId: string,
  voucherId: string,
) => {
  const draft = await VoucherModel.findOne({
    _id: voucherId,
    branchId: ctx.branchId,
  }).lean();
  if (!draft) throw voucherNotFound();
  if (draft.status !== "draft") throw notDraft();

  const built = await buildVoucher(ctx.companyId, storedToInput(draft));
  await commitPosting(ctx, userId, built, draft._id);
  return getVoucher(ctx, draft._id);
};
