import { Types } from "mongoose";
import { VOUCHER_TYPES, type VoucherType } from "../config/voucherTypes.ts";
import { LedgerEntryModel } from "../models/ledgerEntry.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { toCsv } from "../utils/csv.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount } from "../utils/money.ts";
import { pageInfo } from "../utils/mongo.ts";
import type {
  AgeingQuery,
  DayBookQuery,
  PeriodReportQuery,
} from "../validators/report.validator.ts";
import {
  type AccountRef,
  financialYearStart,
  loadAccounts,
  resolveReportScope,
  scopeInfo,
} from "./reportScope.service.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

const systemAccount = (accounts: Map<string, AccountRef>, key: string) => {
  const account = [...accounts.values()].find((a) => a.systemKey === key);
  if (!account) {
    throw new ApiError(
      409,
      "COMPANY_SETUP_INCOMPLETE",
      `The company has no ${key} system account`,
    );
  }
  return account;
};

const namedParties = async (ids: Types.ObjectId[]) => {
  const parties = await PartyModel.find({ _id: { $in: ids } })
    .select("code name")
    .lean();
  return new Map(
    parties.map((p) => [
      p._id.toString(),
      { id: p._id.toString(), code: p.code, name: p.name },
    ]),
  );
};

type DayBookGroup = {
  _id: { voucherId: Types.ObjectId; isReversal: boolean };
  date: Date;
  number: string;
  type: VoucherType;
  branchId: Types.ObjectId;
  narration: string;
  debit: number;
  credit: number;
  rows: {
    accountId: Types.ObjectId;
    partyId: Types.ObjectId | null;
    debit: number;
    credit: number;
  }[];
};

export const DAY_BOOK_EXPORT_LIMIT = 10_000;

export const dayBook = async (
  ctx: BranchContext,
  userId: string,
  query: DayBookQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const from = query.from ?? query.to;
  const match = {
    ...scope.match,
    date: { $gte: from, $lte: query.to },
    ...(query.type ? { voucherType: { $in: query.type } } : {}),
  };

  const [paged] = await LedgerEntryModel.aggregate<{
    vouchers: DayBookGroup[];
    count: { n: number }[];
  }>([
    { $match: match },
    { $sort: { date: 1, voucherNumber: 1, _id: 1 } },
    {
      $group: {
        _id: {
          voucherId: "$voucherId",
          isReversal: { $ifNull: ["$isReversal", false] },
        },
        date: { $first: "$date" },
        number: { $first: "$voucherNumber" },
        type: { $first: "$voucherType" },
        branchId: { $first: "$branchId" },
        narration: { $first: "$narration" },
        debit: { $sum: "$debit" },
        credit: { $sum: "$credit" },
        rows: {
          $push: {
            accountId: "$accountId",
            partyId: "$partyId",
            debit: "$debit",
            credit: "$credit",
          },
        },
      },
    },
    { $sort: { date: 1, number: 1, "_id.isReversal": 1 } },
    {
      $facet: {
        vouchers: [
          { $skip: (query.page - 1) * query.limit },
          { $limit: query.limit },
        ],
        count: [{ $count: "n" }],
      },
    },
  ]);
  const totalsByBranch = await LedgerEntryModel.aggregate<{
    _id: Types.ObjectId;
    debit: number;
    credit: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: "$branchId",
        debit: { $sum: "$debit" },
        credit: { $sum: "$credit" },
      },
    },
  ]);

  const vouchers = paged?.vouchers ?? [];
  const accounts = await loadAccounts(scope.companyId);
  const parties = await namedParties(
    vouchers.flatMap((v) =>
      v.rows.flatMap((r) => (r.partyId ? [r.partyId] : [])),
    ),
  );
  const branchById = new Map(scope.branches.map((b) => [b.id, b]));
  const ref = (id: Types.ObjectId | null) =>
    id ? (parties.get(id.toString()) ?? null) : null;

  const debit = totalsByBranch.reduce((sum, t) => sum + t.debit, 0);
  const credit = totalsByBranch.reduce((sum, t) => sum + t.credit, 0);

  return {
    report: "day-book",
    ...scopeInfo(scope),
    period: { from: formatDateOnly(from), to: formatDateOnly(query.to) },
    vouchers: vouchers.map((v) => {
      const account = (id: Types.ObjectId) => {
        const a = accounts.get(id.toString());
        return a ? { id: a.id, code: a.code, name: a.name } : null;
      };
      const branch = branchById.get(v.branchId.toString());
      return {
        voucherId: v._id.voucherId.toString(),
        isReversal: v._id.isReversal,
        date: formatDateOnly(v.date),
        number: v.number,
        type: v.type,
        typeName: VOUCHER_TYPES[v.type],
        branch: branch ? { id: branch.id, code: branch.code } : null,
        party: ref(v.rows.find((r) => r.partyId)?.partyId ?? null),
        narration: v.narration,
        debit: formatAmount(v.debit),
        credit: formatAmount(v.credit),
        rows: v.rows.map((r) => ({
          account: account(r.accountId),
          party: ref(r.partyId),
          debit: formatAmount(r.debit),
          credit: formatAmount(r.credit),
        })),
      };
    }),
    totals: {
      debit: formatAmount(debit),
      credit: formatAmount(credit),
      balanced: debit === credit,
      ...(scope.kind === "company"
        ? {
            byBranch: scope.branches.map((b) => {
              const t = totalsByBranch.find((x) => x._id.toString() === b.id);
              return {
                branchId: b.id,
                branchCode: b.code,
                debit: formatAmount(t?.debit ?? 0),
                credit: formatAmount(t?.credit ?? 0),
              };
            }),
          }
        : {}),
    },
    pagination: pageInfo(query.page, query.limit, paged?.count[0]?.n ?? 0),
  };
};

export const dayBookCsv = (report: Awaited<ReturnType<typeof dayBook>>) =>
  toCsv(
    [
      "Date",
      "Voucher",
      "Type",
      "Branch",
      "Reversal",
      "Account code",
      "Account",
      "Party",
      "Debit",
      "Credit",
      "Narration",
    ],
    [
      ...report.vouchers.flatMap((v) =>
        v.rows.map((r) => [
          v.date,
          v.number,
          v.type,
          v.branch?.code ?? "",
          v.isReversal ? "yes" : "",
          r.account?.code ?? "",
          r.account?.name ?? "",
          r.party ? `${r.party.code} ${r.party.name}` : "",
          r.debit,
          r.credit,
          v.narration,
        ]),
      ),
      [
        "",
        "",
        "",
        "",
        "",
        "",
        "Total",
        "",
        report.totals.debit,
        report.totals.credit,
        "",
      ],
    ],
  );

const BUCKETS = ["0-30", "31-60", "61-90", "90+"] as const;

const bucketOf = (ageDays: number) =>
  ageDays <= 30 ? 0 : ageDays <= 60 ? 1 : ageDays <= 90 ? 2 : 3;

export const partyAgeing = async (
  ctx: BranchContext,
  userId: string,
  query: AgeingQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const accounts = await loadAccounts(scope.companyId);
  const isCustomer = query.partyType === "customer";
  const control = systemAccount(
    accounts,
    isCustomer ? "CUSTOMERS" : "SUPPLIERS",
  );

  const days = await LedgerEntryModel.aggregate<{
    _id: { partyId: Types.ObjectId; date: Date };
    debit: number;
    credit: number;
  }>([
    {
      $match: {
        ...scope.match,
        accountId: new Types.ObjectId(control.id),
        partyId: { $ne: null },
        date: { $lte: query.asOf },
      },
    },
    {
      $group: {
        _id: { partyId: "$partyId", date: "$date" },
        debit: { $sum: "$debit" },
        credit: { $sum: "$credit" },
      },
    },
    { $sort: { "_id.partyId": 1, "_id.date": 1 } },
  ]);

  const perParty = new Map<
    string,
    {
      partyId: Types.ObjectId;
      open: { date: Date; amount: number }[];
      unapplied: number;
    }
  >();
  for (const day of days) {
    const key = day._id.partyId.toString();
    const state = perParty.get(key) ?? {
      partyId: day._id.partyId,
      open: [],
      unapplied: 0,
    };
    let charge = isCustomer ? day.debit : day.credit;
    let settle = isCustomer ? day.credit : day.debit;

    const used = Math.min(state.unapplied, charge);
    state.unapplied -= used;
    charge -= used;
    if (charge > 0) state.open.push({ date: day._id.date, amount: charge });

    while (settle > 0 && state.open.length > 0) {
      const oldest = state.open[0]!;
      const take = Math.min(oldest.amount, settle);
      oldest.amount -= take;
      settle -= take;
      if (oldest.amount === 0) state.open.shift();
    }
    state.unapplied += settle;
    perParty.set(key, state);
  }

  const parties = await namedParties(
    [...perParty.values()].map((p) => p.partyId),
  );
  const totals = { buckets: [0, 0, 0, 0], unapplied: 0, balance: 0 };

  const rows = [...perParty.values()]
    .map((state) => {
      const buckets = [0, 0, 0, 0];
      for (const item of state.open) {
        const age = Math.floor(
          (query.asOf.getTime() - item.date.getTime()) / DAY_MS,
        );
        buckets[bucketOf(age)]! += item.amount;
      }
      const balance = buckets.reduce((a, b) => a + b, 0) - state.unapplied;
      return { state, buckets, balance };
    })
    .filter((r) => r.balance !== 0 || r.state.unapplied !== 0)
    .map(({ state, buckets, balance }) => {
      buckets.forEach((value, i) => (totals.buckets[i]! += value));
      totals.unapplied += state.unapplied;
      totals.balance += balance;
      return {
        party: parties.get(state.partyId.toString()) ?? {
          id: state.partyId.toString(),
          code: "",
          name: "",
        },
        buckets: Object.fromEntries(
          BUCKETS.map((name, i) => [name, formatAmount(buckets[i] ?? 0)]),
        ),
        unapplied: formatAmount(state.unapplied),
        balance: formatAmount(balance),
      };
    })
    .sort((a, b) => a.party.name.localeCompare(b.party.name));

  return {
    report: "party-ageing",
    ...scopeInfo(scope),
    partyType: query.partyType,
    asOf: formatDateOnly(query.asOf),
    buckets: [...BUCKETS],
    parties: rows,
    totals: {
      buckets: Object.fromEntries(
        BUCKETS.map((name, i) => [name, formatAmount(totals.buckets[i] ?? 0)]),
      ),
      unapplied: formatAmount(totals.unapplied),
      balance: formatAmount(totals.balance),
    },
  };
};

export const partyAgeingCsv = (
  report: Awaited<ReturnType<typeof partyAgeing>>,
) =>
  toCsv(
    [
      "Code",
      "Party",
      ...BUCKETS.map((b) => `${b} days`),
      "Unapplied",
      "Balance",
    ],
    [
      ...report.parties.map((r) => [
        r.party.code,
        r.party.name,
        ...BUCKETS.map((b) => r.buckets[b]),
        r.unapplied,
        r.balance,
      ]),
      [
        "",
        "Total",
        ...BUCKETS.map((b) => report.totals.buckets[b]),
        report.totals.unapplied,
        report.totals.balance,
      ],
    ],
  );

export const vatReport = async (
  ctx: BranchContext,
  userId: string,
  query: PeriodReportQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const accounts = await loadAccounts(scope.companyId);
  const from =
    query.from ?? (await financialYearStart(scope.companyId, query.to)).start;
  const output = systemAccount(accounts, "VAT_OUTPUT");
  const input = systemAccount(accounts, "VAT_INPUT");

  const byLine = await VoucherModel.aggregate<{
    _id: { type: "SI" | "CN" | "PI" | "DN"; taxCode: string; taxRate: number };
    net: number;
    vat: number;
  }>([
    {
      $match: {
        ...scope.match,
        status: "posted",
        type: { $in: ["SI", "CN", "PI", "DN"] },
        date: { $gte: from, $lte: query.to },
      },
    },
    { $unwind: "$lines" },
    {
      $group: {
        _id: {
          type: "$type",
          taxCode: "$lines.taxCode",
          taxRate: "$lines.taxRate",
        },
        net: { $sum: { $ifNull: ["$lines.baseNet", "$lines.net"] } },
        vat: { $sum: { $ifNull: ["$lines.baseVat", "$lines.vat"] } },
      },
    },
  ]);

  const rates = new Map<
    string,
    {
      taxCode: string;
      rate: number;
      salesNet: number;
      outputVat: number;
      purchasesNet: number;
      inputVat: number;
    }
  >();
  for (const row of byLine) {
    const key = `${row._id.taxCode}|${row._id.taxRate}`;
    const entry = rates.get(key) ?? {
      taxCode: row._id.taxCode,
      rate: row._id.taxRate,
      salesNet: 0,
      outputVat: 0,
      purchasesNet: 0,
      inputVat: 0,
    };
    const sign = row._id.type === "SI" || row._id.type === "PI" ? 1 : -1;
    if (row._id.type === "SI" || row._id.type === "CN") {
      entry.salesNet += sign * row.net;
      entry.outputVat += sign * row.vat;
    } else {
      entry.purchasesNet += sign * row.net;
      entry.inputVat += sign * row.vat;
    }
    rates.set(key, entry);
  }
  const rateRows = [...rates.values()].sort(
    (a, b) => b.rate - a.rate || a.taxCode.localeCompare(b.taxCode),
  );
  const fromVouchers = rateRows.reduce(
    (t, r) => ({
      salesNet: t.salesNet + r.salesNet,
      outputVat: t.outputVat + r.outputVat,
      purchasesNet: t.purchasesNet + r.purchasesNet,
      inputVat: t.inputVat + r.inputVat,
    }),
    { salesNet: 0, outputVat: 0, purchasesNet: 0, inputVat: 0 },
  );

  const ledger = await LedgerEntryModel.aggregate<{
    _id: Types.ObjectId;
    debit: number;
    credit: number;
  }>([
    {
      $match: {
        ...scope.match,
        accountId: {
          $in: [new Types.ObjectId(output.id), new Types.ObjectId(input.id)],
        },
        date: { $gte: from, $lte: query.to },
      },
    },
    {
      $group: {
        _id: "$accountId",
        debit: { $sum: "$debit" },
        credit: { $sum: "$credit" },
      },
    },
  ]);
  const movement = (id: string) =>
    ledger.find((l) => l._id.toString() === id) ?? { debit: 0, credit: 0 };
  const outputVat = movement(output.id).credit - movement(output.id).debit;
  const inputVat = movement(input.id).debit - movement(input.id).credit;

  return {
    report: "vat",
    ...scopeInfo(scope),
    period: { from: formatDateOnly(from), to: formatDateOnly(query.to) },
    byRate: rateRows.map((r) => ({
      taxCode: r.taxCode,
      rate: r.rate,
      sales: { net: formatAmount(r.salesNet), vat: formatAmount(r.outputVat) },
      purchases: {
        net: formatAmount(r.purchasesNet),
        vat: formatAmount(r.inputVat),
      },
    })),
    totals: {
      salesNet: formatAmount(fromVouchers.salesNet),
      outputVat: formatAmount(fromVouchers.outputVat),
      purchasesNet: formatAmount(fromVouchers.purchasesNet),
      inputVat: formatAmount(fromVouchers.inputVat),
    },
    ledger: {
      outputVat: formatAmount(outputVat),
      inputVat: formatAmount(inputVat),
      netPayable: formatAmount(outputVat - inputVat),
      result: outputVat - inputVat >= 0 ? "payable" : "refundable",
    },
    adjustments: {
      outputVat: formatAmount(outputVat - fromVouchers.outputVat),
      inputVat: formatAmount(inputVat - fromVouchers.inputVat),
    },
  };
};

export const vatReportCsv = (report: Awaited<ReturnType<typeof vatReport>>) =>
  toCsv(
    [
      "Tax code",
      "Rate %",
      "Sales net",
      "Output VAT",
      "Purchases net",
      "Input VAT",
    ],
    [
      ...report.byRate.map((r) => [
        r.taxCode,
        r.rate,
        r.sales.net,
        r.sales.vat,
        r.purchases.net,
        r.purchases.vat,
      ]),
      [
        "Total",
        "",
        report.totals.salesNet,
        report.totals.outputVat,
        report.totals.purchasesNet,
        report.totals.inputVat,
      ],
      [],
      ["Output VAT (ledger)", "", "", report.ledger.outputVat, "", ""],
      ["Input VAT (ledger)", "", "", "", "", report.ledger.inputVat],
      [
        "Adjustments (journals)",
        "",
        "",
        report.adjustments.outputVat,
        "",
        report.adjustments.inputVat,
      ],
      [
        `Net VAT ${report.ledger.result}`,
        "",
        "",
        report.ledger.netPayable,
        "",
        "",
      ],
    ],
  );
