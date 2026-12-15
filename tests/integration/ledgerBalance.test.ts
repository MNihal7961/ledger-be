// required test 2: debit = credit for every voucher, and the trial balance always balances.
// an unbalanced voucher saves nothing at all
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  ADMIN_EMAIL,
  type Client,
  type Masters,
  type TestApp,
  loadMasters,
  startTestApp,
  toMinor,
  today,
  workedExampleInvoice,
} from "./testApp.ts";

let app: TestApp;
let dxb: Client;
let auh: Client;
let masters: Masters;

const itemVoucher = (type: string, party: string) => ({
  type,
  date: today(),
  partyId: masters.party(party),
  post: true,
  lines: [
    { itemId: masters.item("ITEM-A"), qty: "2", rate: "125.50", discountPercent: "2.5" },
    { itemId: masters.item("ITEM-C"), qty: "1.5", rate: "50.00" },
  ],
});

const everyType = () => [
  workedExampleInvoice(masters),
  itemVoucher("PI", "S001"),
  itemVoucher("CN", "C001"),
  itemVoucher("DN", "S001"),
  {
    type: "RV",
    date: today(),
    partyId: masters.party("C001"),
    cashBankAccountId: masters.account("BANK"),
    amount: "700.00",
    post: true,
  },
  {
    type: "PV",
    date: today(),
    partyId: masters.party("S001"),
    cashBankAccountId: masters.account("CASH"),
    amount: "120.40",
    post: true,
  },
  {
    type: "JV",
    date: today(),
    post: true,
    entries: [
      { accountId: masters.account("CASH"), debit: "333.33" },
      { accountId: masters.account("BANK"), debit: "0.01" },
      { accountId: masters.account("CAPITAL"), credit: "333.34" },
    ],
  },
];

const ledgerTotals = async (filter: Record<string, unknown>) => {
  const rows = await app.mongoose.connection
    .collection("ledgerentries")
    .aggregate<{ _id: unknown; debit: number; credit: number; rows: number }>([
      { $match: filter },
      {
        $group: {
          _id: "$voucherId",
          debit: { $sum: "$debit" },
          credit: { $sum: "$credit" },
          rows: { $sum: 1 },
        },
      },
    ])
    .toArray();
  return rows;
};

before(async () => {
  app = await startTestApp();
  dxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  auh = await app.as(ADMIN_EMAIL, app.branchIds.AUH);
  masters = await loadMasters(dxb);
});

after(async () => {
  await app.close();
});

describe("double entry", () => {
  test("every voucher type posts rows where total debit = total credit", async () => {
    for (const input of everyType()) {
      const res = await dxb.post("/vouchers", input);
      assert.equal(res.status, 201, `${input.type}: ${JSON.stringify(res.body)}`);
      const { totalDebit, totalCredit, rows } = res.body.ledger;
      assert.ok(rows.length >= 2, `${input.type} posts at least two rows`);
      assert.equal(totalDebit, totalCredit, `${input.type} balances`);
      assert.ok(toMinor(totalDebit) > 0);
    }

    // and in the database itself, voucher by voucher
    const stored = await ledgerTotals({});
    assert.equal(stored.length, 7);
    for (const voucher of stored) assert.equal(voucher.debit, voucher.credit);
  });

  test("an unbalanced journal is rejected and nothing is saved", async () => {
    const vouchersBefore = await app.mongoose.connection
      .collection("vouchers")
      .countDocuments();
    const rowsBefore = await app.mongoose.connection
      .collection("ledgerentries")
      .countDocuments();

    const res = await dxb.post("/vouchers", {
      type: "JV",
      date: today(),
      post: true,
      entries: [
        { accountId: masters.account("CASH"), debit: "100.00" },
        { accountId: masters.account("CAPITAL"), credit: "99.99" },
      ],
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.code, "uses the one error format");

    assert.equal(
      await app.mongoose.connection.collection("vouchers").countDocuments(),
      vouchersBefore,
    );
    assert.equal(
      await app.mongoose.connection.collection("ledgerentries").countDocuments(),
      rowsBefore,
    );
  });

  test("the trial balance balances for a branch and for the whole company", async () => {
    for (const input of everyType()) await auh.post("/vouchers", input);

    for (const client of [dxb, auh]) {
      const tb = await client.get("/reports/trial-balance");
      assert.equal(tb.status, 200);
      assert.equal(tb.body.totals.balanced, true);
      assert.equal(tb.body.totals.debit, tb.body.totals.credit);
      assert.equal(tb.body.totals.closingDebit, tb.body.totals.closingCredit);

      // the totals are the sum of the rows, so nothing is lost between rows and totals
      const sum = (key: string) =>
        tb.body.rows.reduce((total: number, row: any) => total + toMinor(row[key]), 0);
      assert.equal(sum("debit"), toMinor(tb.body.totals.debit));
      assert.equal(sum("credit"), toMinor(tb.body.totals.credit));
    }

    const company = await dxb.get("/reports/trial-balance?scope=company");
    assert.equal(company.status, 200, JSON.stringify(company.body));
    assert.equal(company.body.totals.balanced, true);
    assert.equal(company.body.totals.debit, company.body.totals.credit);
  });

  test("the trial balance still balances after edits and cancellations", async () => {
    const invoice = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const edited = await dxb.put(
      `/vouchers/${invoice.body.id}`,
      workedExampleInvoice(masters, {
        version: invoice.body.version,
        lines: [{ itemId: masters.item("ITEM-B"), qty: "7", rate: "99.99" }],
      }),
    );
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const cancelled = await dxb.post(`/vouchers/${invoice.body.id}/cancel`, {
      reason: "Raised in error",
      version: edited.body.version,
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));

    const tb = await dxb.get("/reports/trial-balance");
    assert.equal(tb.body.totals.balanced, true);
    for (const voucher of await ledgerTotals({})) {
      assert.equal(voucher.debit, voucher.credit);
    }
  });
});
