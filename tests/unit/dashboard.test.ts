import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type AccountClass,
  type LedgerMonthRow,
  summarizeLedger,
  topParties,
  trailingMonths,
} from "../../src/utils/dashboard.ts";

const utc = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe("trailingMonths", () => {
  test("returns the 12 months ending with the month of asOf, oldest first", () => {
    assert.deepEqual(trailingMonths(utc("2026-03-15"), 12), [
      "2025-04",
      "2025-05",
      "2025-06",
      "2025-07",
      "2025-08",
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
  });

  test("handles the last day of a month and a short count", () => {
    assert.deepEqual(trailingMonths(utc("2026-12-31"), 3), [
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
  });
});

const CLASSES: Record<string, AccountClass> = {
  sales: "income",
  rent: "expense",
  cash: "cash",
  bank: "cash",
  customers: "other",
};
const classOf = (accountId: string) => CLASSES[accountId] ?? "other";

const row = (
  month: string,
  accountId: string,
  debit: number,
  credit: number,
  extra: Partial<LedgerMonthRow> = {},
): LedgerMonthRow => ({
  month,
  accountId,
  inYear: true,
  isReversal: false,
  debit,
  credit,
  ...extra,
});

describe("summarizeLedger", () => {
  const months = ["2026-10", "2026-11", "2026-12"];

  test("income is credit − debit and expenses are debit − credit, per month", () => {
    const result = summarizeLedger(
      [
        row("2026-11", "sales", 0, 100_00),
        row("2026-11", "sales", 10_00, 0), // a sales return
        row("2026-12", "rent", 30_00, 0),
      ],
      classOf,
      months,
    );
    assert.deepEqual(
      result.months.map((m) => [m.month, m.income, m.expenses]),
      [
        ["2026-10", 0, 0],
        ["2026-11", 90_00, 0],
        ["2026-12", 0, 30_00],
      ],
    );
  });

  test("the year totals count only rows inside the financial year", () => {
    const result = summarizeLedger(
      [
        row("2026-10", "sales", 0, 50_00, { inYear: false }),
        row("2026-11", "sales", 0, 70_00),
        row("2026-11", "rent", 20_00, 0),
      ],
      classOf,
      months,
    );
    assert.deepEqual(result.year, { income: 70_00, expenses: 20_00 });
  });

  test("cash in and out come from cash and bank accounts, with a running balance", () => {
    const result = summarizeLedger(
      [
        row("2026-08", "cash", 500_00, 0, { inYear: false }), // before the window
        row("2026-11", "cash", 200_00, 50_00),
        row("2026-11", "bank", 100_00, 0),
        row("2026-12", "bank", 0, 80_00),
      ],
      classOf,
      months,
    );
    assert.deepEqual(
      result.months.map((m) => [m.cashIn, m.cashOut, m.cashBalance]),
      [
        [0, 0, 500_00],
        [300_00, 50_00, 750_00],
        [0, 80_00, 670_00],
      ],
    );
    assert.equal(result.cashAndBank, 670_00);
  });

  test("a reversal reduces the side it reverses instead of adding to the other", () => {
    // A receipt of 100 into cash, cancelled in the same month.
    const result = summarizeLedger(
      [
        row("2026-12", "cash", 100_00, 0),
        row("2026-12", "cash", 0, 100_00, { isReversal: true }),
        row("2026-12", "sales", 0, 40_00),
        row("2026-12", "sales", 40_00, 0, { isReversal: true }),
      ],
      classOf,
      months,
    );
    const december = result.months[2];
    assert.equal(december?.cashIn, 0);
    assert.equal(december?.cashOut, 0);
    assert.equal(december?.cashBalance, 0);
    assert.equal(december?.income, 0);
  });

  test("rows after the window are ignored and other accounts never count", () => {
    const result = summarizeLedger(
      [row("2027-01", "cash", 999_00, 0), row("2026-12", "customers", 5_00, 0)],
      classOf,
      months,
    );
    assert.equal(result.cashAndBank, 0);
    assert.ok(result.months.every((m) => m.income === 0 && m.cashIn === 0));
  });
});

describe("topParties", () => {
  const party = (name: string, amount: number) => ({ name, amount });

  test("keeps the largest positive amounts, largest first, up to the limit", () => {
    const result = topParties(
      [
        party("Beta", 300),
        party("Alpha", 500),
        party("Gamma", 0),
        party("Delta", -20),
        party("Epsilon", 100),
      ],
      2,
    );
    assert.deepEqual(
      result.map((p) => p.name),
      ["Alpha", "Beta"],
    );
  });

  test("breaks ties by name so the order is stable", () => {
    const result = topParties([party("Zed", 100), party("Amy", 100)], 5);
    assert.deepEqual(
      result.map((p) => p.name),
      ["Amy", "Zed"],
    );
  });
});
