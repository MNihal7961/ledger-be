import type { Types } from "mongoose";
import type { ItemVoucherType } from "../config/voucherTypes.ts";
import type { SystemAccountKey } from "../models/account.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatAmount } from "../utils/money.ts";

// Integer arithmetic only. Quantities have up to 3 decimals and percentages up to 2, so
// they become exact integers (thousandths, hundredths) and every product is a BigInt.

const roundDivHalfUp = (numerator: bigint, denominator: bigint) =>
  (numerator * 2n + denominator) / (denominator * 2n);

const thousandths = (qty: number) => BigInt(Math.round(qty * 1000));
const hundredths = (percent: number) => BigInt(Math.round(percent * 100));

export type LineInput = {
  qty: number;
  rate: number;
  discountPercent: number;
  taxRate: number;
};

// line amount = qty × rate, discount = amount × % ÷ 100, net = amount − discount,
// VAT = net × % ÷ 100, total = net + VAT; each rounded half-up to 2 decimals (1 fil).
export const calculateLine = ({
  qty,
  rate,
  discountPercent,
  taxRate,
}: LineInput) => {
  const amount = roundDivHalfUp(thousandths(qty) * BigInt(rate), 1000n);
  const discount = roundDivHalfUp(
    amount * hundredths(discountPercent),
    10_000n,
  );
  const net = amount - discount;
  const vat = roundDivHalfUp(net * hundredths(taxRate), 10_000n);
  return {
    amount: Number(amount),
    discount: Number(discount),
    net: Number(net),
    vat: Number(vat),
    total: Number(net + vat),
  };
};

export type LineAmounts = ReturnType<typeof calculateLine>;

export type Totals = {
  amount: number;
  discount: number;
  net: number;
  vat: number;
  roundOff: number;
  total: number;
};

// Adds the already-rounded lines; roundOff is the user's adjustment to the payable total.
export const sumLines = (lines: LineAmounts[], roundOff = 0): Totals => {
  const sum = (key: keyof LineAmounts) =>
    lines.reduce((total, line) => total + line[key], 0);
  return {
    amount: sum("amount"),
    discount: sum("discount"),
    net: sum("net"),
    vat: sum("vat"),
    roundOff,
    total: sum("total") + roundOff,
  };
};

export type PostingRow = {
  accountId: Types.ObjectId;
  partyId: Types.ObjectId | null;
  debit: number;
  credit: number;
  currency?: string;
  foreignDebit?: number;
  foreignCredit?: number;
};

type SystemAccounts = Map<SystemAccountKey, Types.ObjectId>;

const row = (
  accountId: Types.ObjectId,
  side: "debit" | "credit",
  amount: number,
  partyId: Types.ObjectId | null = null,
): PostingRow => ({
  accountId,
  partyId,
  debit: side === "debit" ? amount : 0,
  credit: side === "credit" ? amount : 0,
});

const opposite = (side: "debit" | "credit") =>
  side === "debit" ? "credit" : "debit";

// Which side the party is on, and where net and VAT go, for each item voucher.
// CN and DN reverse SI and PI into the returns accounts and reverse the VAT.
const ITEM_POSTING: Record<
  ItemVoucherType,
  {
    partyAccount: SystemAccountKey;
    partySide: "debit" | "credit";
    net: SystemAccountKey;
    vat: SystemAccountKey;
  }
> = {
  SI: {
    partyAccount: "CUSTOMERS",
    partySide: "debit",
    net: "SALES",
    vat: "VAT_OUTPUT",
  },
  PI: {
    partyAccount: "SUPPLIERS",
    partySide: "credit",
    net: "PURCHASES",
    vat: "VAT_INPUT",
  },
  CN: {
    partyAccount: "CUSTOMERS",
    partySide: "credit",
    net: "SALES_RETURNS",
    vat: "VAT_OUTPUT",
  },
  DN: {
    partyAccount: "SUPPLIERS",
    partySide: "debit",
    net: "PURCHASE_RETURNS",
    vat: "VAT_INPUT",
  },
};

export const ITEM_SYSTEM_ACCOUNTS = (
  type: ItemVoucherType,
): SystemAccountKey[] => {
  const rule = ITEM_POSTING[type];
  return [rule.partyAccount, rule.net, rule.vat, "ROUND_OFF"];
};

const account = (accounts: SystemAccounts, key: SystemAccountKey) => {
  const id = accounts.get(key);
  if (!id) {
    throw new ApiError(
      409,
      "COMPANY_SETUP_INCOMPLETE",
      `The company has no ${key} system account. Run the seed or contact an administrator.`,
    );
  }
  return id;
};

// SI: Dr Customer total / Cr Sales net, Cr VAT Output VAT
// PI: Dr Purchases net, Dr VAT Input VAT / Cr Supplier total
// CN: Dr Sales Returns net, Dr VAT Output VAT / Cr Customer total
// DN: Dr Supplier total / Cr Purchase Returns net, Cr VAT Input VAT
// A positive round-off sits on the net/VAT side, a negative one on the party side.
export const itemVoucherRows = (
  type: ItemVoucherType,
  totals: Totals,
  partyId: Types.ObjectId,
  accounts: SystemAccounts,
): PostingRow[] => {
  const rule = ITEM_POSTING[type];
  const other = opposite(rule.partySide);
  const rows = [
    row(
      account(accounts, rule.partyAccount),
      rule.partySide,
      totals.total,
      partyId,
    ),
    row(account(accounts, rule.net), other, totals.net),
    row(account(accounts, rule.vat), other, totals.vat),
  ];
  if (totals.roundOff > 0) {
    rows.push(row(account(accounts, "ROUND_OFF"), other, totals.roundOff));
  } else if (totals.roundOff < 0) {
    rows.push(
      row(account(accounts, "ROUND_OFF"), rule.partySide, -totals.roundOff),
    );
  }
  return rows;
};

// RV: Dr Cash/Bank / Cr Customer.  PV: Dr Supplier / Cr Cash/Bank.
// In a foreign currency the two sides can differ; the gap goes to Exchange Gain/Loss.
export const paymentVoucherRows = (
  type: "RV" | "PV",
  amounts: { cash: number; party: number },
  cashBankAccountId: Types.ObjectId,
  partyId: Types.ObjectId,
  accounts: SystemAccounts,
): PostingRow[] => {
  const rows =
    type === "RV"
      ? [
          row(cashBankAccountId, "debit", amounts.cash),
          row(account(accounts, "CUSTOMERS"), "credit", amounts.party, partyId),
        ]
      : [
          row(account(accounts, "SUPPLIERS"), "debit", amounts.party, partyId),
          row(cashBankAccountId, "credit", amounts.cash),
        ];
  const gap =
    type === "RV" ? amounts.cash - amounts.party : amounts.party - amounts.cash;
  if (gap > 0) {
    rows.push(row(account(accounts, "EXCHANGE_DIFFERENCE"), "credit", gap));
  } else if (gap < 0) {
    rows.push(row(account(accounts, "EXCHANGE_DIFFERENCE"), "debit", -gap));
  }
  return rows;
};

// Drops zero rows and refuses anything where total debit ≠ total credit.
export const balancedRows = (rows: PostingRow[]) => {
  const nonZero = rows.filter((r) => r.debit > 0 || r.credit > 0);
  const debit = nonZero.reduce((sum, r) => sum + r.debit, 0);
  const credit = nonZero.reduce((sum, r) => sum + r.credit, 0);
  if (debit !== credit || debit === 0) {
    const message =
      debit === 0
        ? "The voucher has no amount to post"
        : `Total debit ${formatAmount(debit)} does not equal total credit ${formatAmount(credit)}`;
    throw new ApiError(400, "VOUCHER_NOT_BALANCED", message, {
      entries: message,
    });
  }
  return { rows: nonZero, debit, credit };
};
