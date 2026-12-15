import type { Types } from "mongoose";
import { LedgerEntryModel } from "../models/ledgerEntry.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { toCsv } from "../utils/csv.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount, formatBalance } from "../utils/money.ts";
import type {
  BalanceSheetQuery,
  PeriodReportQuery,
  TrialBalanceQuery,
} from "../validators/report.validator.ts";
import {
  type AccountRef,
  accountView,
  addTo,
  type BranchAmounts,
  financialYearStart,
  loadAccounts,
  type ReportScope,
  resolveReportScope,
  scopeInfo,
} from "./reportScope.service.ts";

type GroupKey = { accountId: Types.ObjectId; branchId: Types.ObjectId };

const debitPart = (minor: number) => (minor > 0 ? minor : 0);
const creditPart = (minor: number) => (minor < 0 ? -minor : 0);

const byBranch = (
  scope: ReportScope,
  amounts: BranchAmounts,
  format: (value: number) => unknown = formatAmount,
) =>
  scope.kind === "company"
    ? {
        byBranch: scope.branches.map((branch) => ({
          branchId: branch.id,
          branchCode: branch.code,
          amount: format(amounts.get(branch.id) ?? 0),
        })),
      }
    : {};

export const trialBalance = async (
  ctx: BranchContext,
  userId: string,
  query: TrialBalanceQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const accounts = await loadAccounts(scope.companyId);
  const from = query.from ?? null;

  const grouped = await LedgerEntryModel.aggregate<{
    _id: GroupKey;
    opening: number;
    debit: number;
    credit: number;
  }>([
    { $match: { ...scope.match, date: { $lte: query.to } } },
    {
      $group: {
        _id: { accountId: "$accountId", branchId: "$branchId" },
        opening: {
          $sum: from
            ? {
                $cond: [
                  { $lt: ["$date", from] },
                  { $subtract: ["$debit", "$credit"] },
                  0,
                ],
              }
            : 0,
        },
        debit: {
          $sum: from
            ? { $cond: [{ $gte: ["$date", from] }, "$debit", 0] }
            : "$debit",
        },
        credit: {
          $sum: from
            ? { $cond: [{ $gte: ["$date", from] }, "$credit", 0] }
            : "$credit",
        },
      },
    },
  ]);

  const perAccount = new Map<
    string,
    { opening: number; debit: number; credit: number; closing: BranchAmounts }
  >();
  for (const row of grouped) {
    const accountId = row._id.accountId.toString();
    const entry = perAccount.get(accountId) ?? {
      opening: 0,
      debit: 0,
      credit: 0,
      closing: new Map(),
    };
    entry.opening += row.opening;
    entry.debit += row.debit;
    entry.credit += row.credit;
    addTo(
      entry.closing,
      row._id.branchId.toString(),
      row.opening + row.debit - row.credit,
    );
    perAccount.set(accountId, entry);
  }

  const totals = {
    openingDebit: 0,
    openingCredit: 0,
    debit: 0,
    credit: 0,
    closingDebit: 0,
    closingCredit: 0,
  };
  const branchClosing: BranchAmounts = new Map();

  const rows = [...perAccount.entries()]
    .flatMap(([accountId, entry]) => {
      const account = accounts.get(accountId);
      return account ? [{ account, ...entry }] : [];
    })
    .filter((row) => row.opening !== 0 || row.debit !== 0 || row.credit !== 0)
    .sort((a, b) => a.account.code.localeCompare(b.account.code))
    .map(({ account, opening, debit, credit, closing }) => {
      const closingBalance = opening + debit - credit;
      totals.openingDebit += debitPart(opening);
      totals.openingCredit += creditPart(opening);
      totals.debit += debit;
      totals.credit += credit;
      totals.closingDebit += debitPart(closingBalance);
      totals.closingCredit += creditPart(closingBalance);
      for (const [branchId, value] of closing) {
        addTo(branchClosing, branchId, value);
      }
      return {
        account: accountView(account),
        opening: formatBalance(opening),
        debit: formatAmount(debit),
        credit: formatAmount(credit),
        closingDebit: formatAmount(debitPart(closingBalance)),
        closingCredit: formatAmount(creditPart(closingBalance)),
        ...byBranch(scope, closing, formatBalance),
      };
    });

  return {
    report: "trial-balance",
    ...scopeInfo(scope),
    period: {
      from: from ? formatDateOnly(from) : null,
      to: formatDateOnly(query.to),
    },
    rows,
    totals: {
      openingDebit: formatAmount(totals.openingDebit),
      openingCredit: formatAmount(totals.openingCredit),
      debit: formatAmount(totals.debit),
      credit: formatAmount(totals.credit),
      closingDebit: formatAmount(totals.closingDebit),
      closingCredit: formatAmount(totals.closingCredit),
      balanced:
        totals.debit === totals.credit &&
        totals.closingDebit === totals.closingCredit,
      ...byBranch(scope, branchClosing, formatBalance),
    },
  };
};

export const trialBalanceCsv = (
  report: Awaited<ReturnType<typeof trialBalance>>,
) =>
  toCsv(
    [
      "Code",
      "Account",
      "Group",
      "Opening",
      "Opening side",
      "Debit",
      "Credit",
      "Closing debit",
      "Closing credit",
    ],
    [
      ...report.rows.map((row) => [
        row.account.code,
        row.account.name,
        row.account.group,
        row.opening.amount,
        row.opening.side ?? "",
        row.debit,
        row.credit,
        row.closingDebit,
        row.closingCredit,
      ]),
      [
        "",
        "Total",
        "",
        "",
        "",
        report.totals.debit,
        report.totals.credit,
        report.totals.closingDebit,
        report.totals.closingCredit,
      ],
    ],
  );

const netByAccount = async (
  scope: ReportScope,
  dateMatch: Record<string, Date>,
  splitBefore?: Date,
) =>
  LedgerEntryModel.aggregate<{
    _id: GroupKey;
    net: number;
    netBefore: number;
  }>([
    { $match: { ...scope.match, date: dateMatch } },
    {
      $group: {
        _id: { accountId: "$accountId", branchId: "$branchId" },
        net: { $sum: { $subtract: ["$debit", "$credit"] } },
        netBefore: {
          $sum: splitBefore
            ? {
                $cond: [
                  { $lt: ["$date", splitBefore] },
                  { $subtract: ["$debit", "$credit"] },
                  0,
                ],
              }
            : 0,
        },
      },
    },
  ]);

type SectionRow = {
  account: AccountRef;
  total: number;
  branches: BranchAmounts;
};

const buildSection = (
  scope: ReportScope,
  rows: SectionRow[],
  extra: SectionRow[] = [],
) => {
  const totalBranches: BranchAmounts = new Map();
  let total = 0;
  const all = [
    ...rows
      .filter((row) => row.total !== 0)
      .sort((a, b) => a.account.code.localeCompare(b.account.code)),
    ...extra,
  ];
  const view = all.map((row) => {
    total += row.total;
    for (const [branchId, value] of row.branches) {
      addTo(totalBranches, branchId, value);
    }
    return {
      account: row.account.id ? accountView(row.account) : null,
      label: row.account.name,
      amount: formatAmount(row.total),
      ...byBranch(scope, row.branches),
    };
  });
  return {
    rows: view,
    total: formatAmount(total),
    ...byBranch(scope, totalBranches),
    raw: { total, branches: totalBranches },
  };
};

const collect = (
  grouped: { _id: GroupKey; net: number; netBefore: number }[],
  accounts: Map<string, AccountRef>,
  groups: string[],
  sign: 1 | -1,
  field: "net" | "netBefore" = "net",
) => {
  const byAccount = new Map<string, SectionRow>();
  for (const row of grouped) {
    const account = accounts.get(row._id.accountId.toString());
    if (!account || !groups.includes(account.group)) continue;
    const entry = byAccount.get(account.id) ?? {
      account,
      total: 0,
      branches: new Map(),
    };
    const value = sign * row[field];
    entry.total += value;
    addTo(entry.branches, row._id.branchId.toString(), value);
    byAccount.set(account.id, entry);
  }
  return [...byAccount.values()];
};

const stripRaw = <T extends { raw: unknown }>({ raw: _raw, ...rest }: T) =>
  rest;

const syntheticAccount = (name: string): AccountRef => ({
  id: "",
  code: "",
  name,
  group: "equity",
  systemKey: null,
});

const sumRows = (rows: SectionRow[]) => {
  const branches: BranchAmounts = new Map();
  let total = 0;
  for (const row of rows) {
    total += row.total;
    for (const [branchId, value] of row.branches) {
      addTo(branches, branchId, value);
    }
  }
  return { total, branches };
};

const subtractBranches = (a: BranchAmounts, b: BranchAmounts) => {
  const result: BranchAmounts = new Map(a);
  for (const [branchId, value] of b) addTo(result, branchId, -value);
  return result;
};

export const profitAndLoss = async (
  ctx: BranchContext,
  userId: string,
  query: PeriodReportQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const accounts = await loadAccounts(scope.companyId);
  const from =
    query.from ?? (await financialYearStart(scope.companyId, query.to)).start;

  const grouped = await netByAccount(scope, { $gte: from, $lte: query.to });
  const income = buildSection(
    scope,
    collect(grouped, accounts, ["income"], -1),
  );
  const expenses = buildSection(
    scope,
    collect(grouped, accounts, ["expense"], 1),
  );
  const netProfit = income.raw.total - expenses.raw.total;

  return {
    report: "profit-and-loss",
    ...scopeInfo(scope),
    period: { from: formatDateOnly(from), to: formatDateOnly(query.to) },
    income: stripRaw(income),
    expenses: stripRaw(expenses),
    netProfit: {
      amount: formatAmount(netProfit),
      result: netProfit >= 0 ? "profit" : "loss",
      ...byBranch(
        scope,
        subtractBranches(income.raw.branches, expenses.raw.branches),
      ),
    },
  };
};

export const profitAndLossCsv = (
  report: Awaited<ReturnType<typeof profitAndLoss>>,
) =>
  toCsv(
    ["Section", "Code", "Account", "Amount"],
    [
      ...report.income.rows.map((row) => [
        "Income",
        row.account?.code ?? "",
        row.label,
        row.amount,
      ]),
      ["Income", "", "Total income", report.income.total],
      ...report.expenses.rows.map((row) => [
        "Expenses",
        row.account?.code ?? "",
        row.label,
        row.amount,
      ]),
      ["Expenses", "", "Total expenses", report.expenses.total],
      [
        "",
        "",
        report.netProfit.result === "profit" ? "Net profit" : "Net loss",
        report.netProfit.amount,
      ],
    ],
  );

export const balanceSheet = async (
  ctx: BranchContext,
  userId: string,
  query: BalanceSheetQuery,
) => {
  const scope = await resolveReportScope(ctx, userId, query.scope);
  const accounts = await loadAccounts(scope.companyId);
  const year = await financialYearStart(scope.companyId, query.asOf);

  const grouped = await netByAccount(scope, { $lte: query.asOf }, year.start);
  const profitRows = collect(grouped, accounts, ["income", "expense"], -1);
  const profitBeforeRows = collect(
    grouped,
    accounts,
    ["income", "expense"],
    -1,
    "netBefore",
  );
  const allProfit = sumRows(profitRows);
  const retained = sumRows(profitBeforeRows);
  const currentYear = {
    total: allProfit.total - retained.total,
    branches: subtractBranches(allProfit.branches, retained.branches),
  };

  const assets = buildSection(scope, collect(grouped, accounts, ["asset"], 1));
  const liabilities = buildSection(
    scope,
    collect(grouped, accounts, ["liability"], -1),
  );
  const equity = buildSection(
    scope,
    collect(grouped, accounts, ["equity"], -1),
    [
      {
        account: syntheticAccount("Retained earnings (previous years)"),
        ...retained,
      },
      {
        account: syntheticAccount(
          `Profit for the year${year.code ? ` (FY ${year.code})` : ""}`,
        ),
        ...currentYear,
      },
    ].filter((row) => row.total !== 0),
  );

  const liabilitiesAndEquity = liabilities.raw.total + equity.raw.total;
  return {
    report: "balance-sheet",
    ...scopeInfo(scope),
    asOf: formatDateOnly(query.asOf),
    assets: stripRaw(assets),
    liabilities: stripRaw(liabilities),
    equity: stripRaw(equity),
    totals: {
      assets: formatAmount(assets.raw.total),
      liabilitiesAndEquity: formatAmount(liabilitiesAndEquity),
      difference: formatAmount(assets.raw.total - liabilitiesAndEquity),
      balanced: assets.raw.total === liabilitiesAndEquity,
    },
  };
};

export const balanceSheetCsv = (
  report: Awaited<ReturnType<typeof balanceSheet>>,
) => {
  const section = (
    name: string,
    data: {
      rows: {
        account: { code: string } | null;
        label: string;
        amount: string;
      }[];
      total: string;
    },
  ) => [
    ...data.rows.map((row) => [
      name,
      row.account?.code ?? "",
      row.label,
      row.amount,
    ]),
    [name, "", `Total ${name.toLowerCase()}`, data.total],
  ];
  return toCsv(
    ["Section", "Code", "Account", "Amount"],
    [
      ...section("Assets", report.assets),
      ...section("Liabilities", report.liabilities),
      ...section("Equity", report.equity),
      [
        "",
        "",
        "Total liabilities and equity",
        report.totals.liabilitiesAndEquity,
      ],
    ],
  );
};
