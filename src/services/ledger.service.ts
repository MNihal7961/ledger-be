import { type ClientSession, Types } from "mongoose";
import { VOUCHER_TYPES, type VoucherType } from "../config/voucherTypes.ts";
import { AccountModel } from "../models/account.model.ts";
import { CompanyModel } from "../models/company.model.ts";
import { LedgerEntryModel } from "../models/ledgerEntry.model.ts";
import { PartyModel } from "../models/party.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { toCsv } from "../utils/csv.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount, formatBalance } from "../utils/money.ts";
import { pageInfo } from "../utils/mongo.ts";
import type { LedgerQuery } from "../validators/ledger.validator.ts";
import type { PostingRow } from "./posting.service.ts";

export type LedgerSource = {
  companyId: string | Types.ObjectId;
  branchId: string | Types.ObjectId;
  financialYearId: Types.ObjectId;
  voucherId: Types.ObjectId;
  voucherNumber: string;
  voucherType: VoucherType;
  date: Date;
  narration: string;
};

const requireTransaction = (session: ClientSession) => {
  if (!session.inTransaction()) {
    throw new Error("Ledger rows must be written inside a transaction");
  }
};

export const writeLedgerRows = async (
  source: LedgerSource,
  rows: PostingRow[],
  session: ClientSession,
) => {
  requireTransaction(session);
  await LedgerEntryModel.insertMany(
    rows.map((row) => ({ ...source, ...row, isReversal: false })),
    { session },
  );
};

export const replaceLedgerRows = async (
  source: LedgerSource,
  rows: PostingRow[],
  session: ClientSession,
) => {
  requireTransaction(session);
  await LedgerEntryModel.deleteMany(
    { voucherId: source.voucherId },
    { session },
  );
  await writeLedgerRows(source, rows, session);
};

export const reverseLedgerRows = async (
  voucherId: Types.ObjectId,
  narration: string,
  session: ClientSession,
) => {
  requireTransaction(session);
  const rows = await LedgerEntryModel.find({
    voucherId,
    isReversal: { $ne: true },
  })
    .select(
      "companyId branchId financialYearId voucherNumber voucherType date accountId partyId debit credit currency foreignDebit foreignCredit",
    )
    .session(session)
    .lean();
  if (rows.length === 0) return;
  await LedgerEntryModel.insertMany(
    rows.map(({ _id, debit, credit, foreignDebit, foreignCredit, ...row }) => ({
      ...row,
      voucherId,
      debit: credit,
      credit: debit,
      foreignDebit: foreignCredit ?? 0,
      foreignCredit: foreignDebit ?? 0,
      narration,
      isReversal: true,
    })),
    { session },
  );
};

type StatementMatch =
  { accountId: Types.ObjectId } | { partyId: Types.ObjectId };

type StatementRow = {
  _id: Types.ObjectId;
  date: Date;
  voucherId: Types.ObjectId;
  voucherNumber: string;
  voucherType: VoucherType;
  accountId: Types.ObjectId;
  partyId: Types.ObjectId | null;
  narration: string;
  debit: number;
  credit: number;
  currency?: string | null;
  foreignDebit?: number;
  foreignCredit?: number;
  isReversal: boolean;
  running: number;
};

const EPOCH = new Date(0);

const buildStatement = async (
  ctx: BranchContext,
  match: StatementMatch,
  query: LedgerQuery,
) => {
  const base = { branchId: new Types.ObjectId(ctx.branchId), ...match };
  const from = query.from ?? EPOCH;
  const inRange = {
    ...base,
    date: { $gte: from, ...(query.to ? { $lte: query.to } : {}) },
  };

  const [summary] = await LedgerEntryModel.aggregate<{
    opening: number;
    debit: number;
    credit: number;
    count: number;
    foreign: number;
  }>([
    { $match: query.to ? { ...base, date: { $lte: query.to } } : base },
    {
      $group: {
        _id: null,
        opening: {
          $sum: {
            $cond: [
              { $lt: ["$date", from] },
              { $subtract: ["$debit", "$credit"] },
              0,
            ],
          },
        },
        debit: { $sum: { $cond: [{ $gte: ["$date", from] }, "$debit", 0] } },
        credit: { $sum: { $cond: [{ $gte: ["$date", from] }, "$credit", 0] } },
        count: { $sum: { $cond: [{ $gte: ["$date", from] }, 1, 0] } },
        foreign: {
          $sum: {
            $subtract: [
              { $ifNull: ["$foreignDebit", 0] },
              { $ifNull: ["$foreignCredit", 0] },
            ],
          },
        },
      },
    },
  ]);
  const opening = summary?.opening ?? 0;
  const debit = summary?.debit ?? 0;
  const credit = summary?.credit ?? 0;
  const count = summary?.count ?? 0;
  const foreignClosing = summary?.foreign ?? 0;

  const rows =
    count === 0
      ? []
      : await LedgerEntryModel.aggregate<StatementRow>([
          { $match: inRange },
          { $sort: { date: 1, _id: 1 } },
          {
            $setWindowFields: {
              sortBy: { date: 1, _id: 1 },
              output: {
                running: {
                  $sum: { $subtract: ["$debit", "$credit"] },
                  window: { documents: ["unbounded", "current"] },
                },
              },
            },
          },
          { $skip: (query.page - 1) * query.limit },
          { $limit: query.limit },
          {
            $project: {
              date: 1,
              voucherId: 1,
              voucherNumber: 1,
              voucherType: 1,
              accountId: 1,
              partyId: 1,
              narration: 1,
              debit: 1,
              credit: 1,
              currency: 1,
              foreignDebit: 1,
              foreignCredit: 1,
              isReversal: 1,
              running: 1,
            },
          },
        ]);

  const [accounts, parties] = await Promise.all([
    AccountModel.find({ _id: { $in: rows.map((row) => row.accountId) } })
      .select("code name")
      .lean(),
    PartyModel.find({
      _id: { $in: rows.flatMap((row) => (row.partyId ? [row.partyId] : [])) },
    })
      .select("code name")
      .lean(),
  ]);
  const named = (doc: { _id: Types.ObjectId; code: string; name: string }) => ({
    id: doc._id.toString(),
    code: doc.code,
    name: doc.name,
  });
  const accountById = new Map(
    accounts.map((account) => [account._id.toString(), named(account)]),
  );
  const partyById = new Map(
    parties.map((party) => [party._id.toString(), named(party)]),
  );

  return {
    period: {
      from: query.from ? formatDateOnly(query.from) : null,
      to: query.to ? formatDateOnly(query.to) : null,
    },
    opening: formatBalance(opening),
    totals: { debit: formatAmount(debit), credit: formatAmount(credit) },
    closing: formatBalance(opening + debit - credit),
    foreignClosing,
    rows: rows.map((row) => ({
      id: row._id.toString(),
      date: formatDateOnly(row.date),
      voucherId: row.voucherId.toString(),
      voucherNumber: row.voucherNumber,
      voucherType: row.voucherType,
      voucherTypeName: VOUCHER_TYPES[row.voucherType],
      account: accountById.get(row.accountId.toString()) ?? null,
      party: row.partyId
        ? (partyById.get(row.partyId.toString()) ?? null)
        : null,
      narration: row.narration,
      debit: formatAmount(row.debit),
      credit: formatAmount(row.credit),
      foreign: row.currency
        ? {
            currency: row.currency,
            debit: formatAmount(row.foreignDebit ?? 0),
            credit: formatAmount(row.foreignCredit ?? 0),
          }
        : null,
      isReversal: row.isReversal,
      balance: formatBalance(opening + row.running),
    })),
    pagination: pageInfo(query.page, query.limit, count),
  };
};

export const getAccountLedger = async (
  ctx: BranchContext,
  accountId: string,
  query: LedgerQuery,
) => {
  const account = await AccountModel.findOne({
    _id: accountId,
    companyId: ctx.companyId,
  })
    .select("code name group isActive")
    .lean();
  if (!account) {
    throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found");
  }

  const { foreignClosing: _foreignClosing, ...statement } =
    await buildStatement(ctx, { accountId: account._id }, query);
  return {
    account: {
      id: account._id.toString(),
      code: account.code,
      name: account.name,
      group: account.group,
      isActive: account.isActive,
    },
    ...statement,
  };
};

export const getPartyLedger = async (
  ctx: BranchContext,
  partyId: string,
  query: LedgerQuery,
) => {
  const party = await PartyModel.findOne({
    _id: partyId,
    companyId: ctx.companyId,
  })
    .select("type code name currency creditLimit isActive")
    .lean();
  if (!party) throw new ApiError(404, "PARTY_NOT_FOUND", "Party not found");
  const [company, statement] = await Promise.all([
    CompanyModel.findById(ctx.companyId).select("baseCurrency").lean(),
    buildStatement(ctx, { partyId: party._id }, query),
  ]);
  const baseCurrency = company?.baseCurrency ?? "AED";
  const currency = party.currency ?? baseCurrency;
  const { foreignClosing, ...rest } = statement;
  return {
    party: {
      id: party._id.toString(),
      type: party.type,
      code: party.code,
      name: party.name,
      currency,
      creditLimit:
        party.creditLimit == null ? null : formatAmount(party.creditLimit),
      isActive: party.isActive,
    },
    baseCurrency,
    ...rest,
    foreignClosing:
      currency === baseCurrency
        ? null
        : { currency, ...formatBalance(foreignClosing) },
  };
};

export const STATEMENT_EXPORT_LIMIT = 10_000;

type StatementView = Omit<
  Awaited<ReturnType<typeof buildStatement>>,
  "foreignClosing"
>;

export const statementCsv = (statement: StatementView) =>
  toCsv(
    [
      "Date",
      "Voucher",
      "Type",
      "Account",
      "Party",
      "Narration",
      "Debit",
      "Credit",
      "Balance",
      "Side",
      "Currency",
      "Foreign debit",
      "Foreign credit",
    ],
    [
      [
        statement.period.from ?? "",
        "",
        "",
        "",
        "",
        "Opening balance",
        "",
        "",
        statement.opening.amount,
        statement.opening.side ?? "",
        "",
        "",
        "",
      ],
      ...statement.rows.map((row) => [
        row.date,
        row.voucherNumber,
        row.voucherType,
        row.account ? `${row.account.code} ${row.account.name}` : "",
        row.party ? `${row.party.code} ${row.party.name}` : "",
        row.isReversal ? `${row.narration} (reversal)` : row.narration,
        row.debit,
        row.credit,
        row.balance.amount,
        row.balance.side ?? "",
        row.foreign?.currency ?? "",
        row.foreign?.debit ?? "",
        row.foreign?.credit ?? "",
      ]),
      [
        "",
        "",
        "",
        "",
        "",
        "Total",
        statement.totals.debit,
        statement.totals.credit,
        "",
        "",
        "",
        "",
        "",
      ],
      [
        statement.period.to ?? "",
        "",
        "",
        "",
        "",
        "Closing balance",
        "",
        "",
        statement.closing.amount,
        statement.closing.side ?? "",
        "",
        "",
        "",
      ],
    ],
  );
