// Pure maths behind GET /reports/dashboard. Amounts are integer minor units.

export type MonthKey = string; // "2026-03"

export type AccountClass = "income" | "expense" | "cash" | "other";

/** Ledger rows summed per month and account, as the dashboard aggregation returns them. */
export type LedgerMonthRow = {
  month: MonthKey;
  accountId: string;
  inYear: boolean;
  isReversal: boolean;
  debit: number;
  credit: number;
};

export type MonthFigures = {
  month: MonthKey;
  income: number;
  expenses: number;
  cashIn: number;
  cashOut: number;
  cashBalance: number;
};

/** The `count` months ending with the month of `asOf`, oldest first. */
export const trailingMonths = (asOf: Date, count: number): MonthKey[] =>
  Array.from({ length: count }, (_, i) =>
    new Date(
      Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() - (count - 1 - i), 1),
    )
      .toISOString()
      .slice(0, 7),
  );

export const summarizeLedger = (
  rows: LedgerMonthRow[],
  classOf: (accountId: string) => AccountClass,
  months: MonthKey[],
) => {
  const first = months[0] ?? "";
  const last = months[months.length - 1] ?? "";
  const byMonth = new Map<MonthKey, MonthFigures>(
    months.map((month) => [
      month,
      { month, income: 0, expenses: 0, cashIn: 0, cashOut: 0, cashBalance: 0 },
    ]),
  );
  const year = { income: 0, expenses: 0 };
  let opening = 0;

  for (const row of rows) {
    if (row.month > last) continue;
    const kind = classOf(row.accountId);
    if (kind === "other") continue;

    if (kind === "cash") {
      if (row.month < first) {
        opening += row.debit - row.credit;
        continue;
      }
      const figures = byMonth.get(row.month);
      if (!figures) continue;
      // A reversal takes back what its voucher did, so it reduces the same side.
      if (row.isReversal) {
        figures.cashIn -= row.credit;
        figures.cashOut -= row.debit;
      } else {
        figures.cashIn += row.debit;
        figures.cashOut += row.credit;
      }
      continue;
    }

    const amount =
      kind === "income" ? row.credit - row.debit : row.debit - row.credit;
    if (row.inYear) {
      if (kind === "income") year.income += amount;
      else year.expenses += amount;
    }
    const figures = byMonth.get(row.month);
    if (!figures) continue;
    if (kind === "income") figures.income += amount;
    else figures.expenses += amount;
  }

  let balance = opening;
  const result = months.map((month) => {
    const figures = byMonth.get(month) as MonthFigures;
    balance += figures.cashIn - figures.cashOut;
    return { ...figures, cashBalance: balance };
  });

  return { months: result, year, cashAndBank: balance };
};

/** The `limit` parties with the largest positive amount, largest first. */
export const topParties = <T extends { name: string; amount: number }>(
  parties: T[],
  limit: number,
): T[] =>
  parties
    .filter((party) => party.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
    .slice(0, limit);
