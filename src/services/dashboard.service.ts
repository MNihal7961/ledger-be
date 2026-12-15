import type { Types } from "mongoose";
import { AccountModel } from "../models/account.model.ts";
import { CompanyModel } from "../models/company.model.ts";
import { LedgerEntryModel } from "../models/ledgerEntry.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { VOUCHER_STATUSES, VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import {
  type AccountClass,
  type LedgerMonthRow,
  summarizeLedger,
  topParties,
  trailingMonths,
} from "../utils/dashboard.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount } from "../utils/money.ts";
import type { DashboardQuery } from "../validators/report.validator.ts";
import { partyAgeing } from "./activityReport.service.ts";
import {
  financialYearStart,
  resolveReportScope,
  scopeInfo,
} from "./reportScope.service.ts";

const MONTHS = 12;
const TOP_CUSTOMERS = 5;

const signed = (minor: number) => formatAmount(minor);

export const dashboard = async (
  ctx: BranchContext,
  userId: string,
  query: DashboardQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const { asOf } = query;
  const year = await financialYearStart(scope.companyId, asOf);
  const months = trailingMonths(asOf, MONTHS);

  const [company, accounts] = await Promise.all([
    CompanyModel.findById(scope.companyId).select("baseCurrency").lean(),
    AccountModel.find({ companyId: scope.companyId })
      .select("group isCashBank systemKey")
      .lean(),
  ]);
  const classes = new Map<string, AccountClass>(
    accounts.map((account) => [
      account._id.toString(),
      account.isCashBank
        ? "cash"
        : account.group === "income"
          ? "income"
          : account.group === "expense"
            ? "expense"
            : "other",
    ]),
  );
  const customersAccount = accounts.find(
    (account) => account.systemKey === "CUSTOMERS",
  );

  const ageing = (partyType: "customer" | "supplier") =>
    partyAgeing(ctx, userId, {
      scope: query.scope,
      format: "json",
      partyType,
      asOf,
    });

  const [grouped, receivables, payables, billed, statuses] = await Promise.all([
    LedgerEntryModel.aggregate<{
      _id: {
        month: string;
        accountId: Types.ObjectId;
        inYear: boolean;
        isReversal: boolean;
      };
      debit: number;
      credit: number;
    }>([
      { $match: { ...scope.match, date: { $lte: asOf } } },
      {
        $group: {
          _id: {
            month: { $dateToString: { format: "%Y-%m", date: "$date" } },
            accountId: "$accountId",
            inYear: { $gte: ["$date", year.start] },
            isReversal: { $ifNull: ["$isReversal", false] },
          },
          debit: { $sum: "$debit" },
          credit: { $sum: "$credit" },
        },
      },
    ]),
    ageing("customer"),
    ageing("supplier"),
    customersAccount
      ? LedgerEntryModel.aggregate<{ _id: Types.ObjectId; amount: number }>([
          {
            $match: {
              ...scope.match,
              accountId: customersAccount._id,
              partyId: { $ne: null },
              voucherType: { $in: ["SI", "CN"] },
              date: { $gte: year.start, $lte: asOf },
            },
          },
          {
            $group: {
              _id: "$partyId",
              amount: { $sum: { $subtract: ["$debit", "$credit"] } },
            },
          },
        ])
      : Promise.resolve([]),
    VoucherModel.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          ...scope.match,
          date: { $gte: year.start, $lte: asOf },
        },
      },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  const rows: LedgerMonthRow[] = grouped.map((row) => ({
    month: row._id.month,
    accountId: row._id.accountId.toString(),
    inYear: row._id.inYear,
    isReversal: row._id.isReversal,
    debit: row.debit,
    credit: row.credit,
  }));
  const summary = summarizeLedger(
    rows,
    (accountId) => classes.get(accountId) ?? "other",
    months,
  );

  const parties = await PartyModel.find({
    _id: { $in: billed.map((customer) => customer._id) },
  })
    .select("code name")
    .lean();
  const partyById = new Map(
    parties.map((party) => [party._id.toString(), party]),
  );
  const topCustomers = topParties(
    billed.flatMap((customer) => {
      const party = partyById.get(customer._id.toString());
      return party
        ? [
            {
              id: customer._id.toString(),
              code: party.code,
              name: party.name,
              amount: customer.amount,
            },
          ]
        : [];
    }),
    TOP_CUSTOMERS,
  );

  const ageingView = (report: Awaited<ReturnType<typeof partyAgeing>>) => ({
    buckets: report.totals.buckets,
    unapplied: report.totals.unapplied,
    balance: report.totals.balance,
  });

  return {
    report: "dashboard",
    ...scopeInfo(scope),
    asOf: formatDateOnly(asOf),
    currency: company?.baseCurrency ?? "AED",
    financialYear: { code: year.code, from: formatDateOnly(year.start) },
    summary: {
      income: signed(summary.year.income),
      expenses: signed(summary.year.expenses),
      netProfit: signed(summary.year.income - summary.year.expenses),
      cashAndBank: signed(summary.cashAndBank),
      receivables: receivables.totals.balance,
      payables: payables.totals.balance,
    },
    months: summary.months.map((figures) => ({
      month: figures.month,
      income: signed(figures.income),
      expenses: signed(figures.expenses),
      netProfit: signed(figures.income - figures.expenses),
      cashIn: signed(figures.cashIn),
      cashOut: signed(figures.cashOut),
      cashBalance: signed(figures.cashBalance),
    })),
    receivablesAgeing: ageingView(receivables),
    payablesAgeing: ageingView(payables),
    topCustomers: topCustomers.map(({ amount, ...party }) => ({
      party,
      amount: formatAmount(amount),
    })),
    vouchers: Object.fromEntries(
      VOUCHER_STATUSES.map((status) => [
        status,
        statuses.find((row) => row._id === status)?.count ?? 0,
      ]),
    ) as Record<(typeof VOUCHER_STATUSES)[number], number>,
  };
};
