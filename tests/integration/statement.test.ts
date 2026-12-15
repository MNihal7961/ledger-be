// required test 8: statement opening + rows = closing, with a running balance on every row.
// the totals come from the server, not from the page that is shown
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
let masters: Masters;

const daysAgo = (days: number) => {
  const date = new Date(`${today()}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

// Dr is positive, Cr negative
const signed = (balance: { amount: string; side: string | null }) =>
  balance.side === "Cr" ? -toMinor(balance.amount) : toMinor(balance.amount);

const checkStatement = (body: any) => {
  let running = signed(body.opening);
  for (const row of body.rows) {
    running += toMinor(row.debit) - toMinor(row.credit);
    assert.equal(signed(row.balance), running, `running balance on ${row.voucherNumber}`);
  }
  assert.equal(
    signed(body.opening) + toMinor(body.totals.debit) - toMinor(body.totals.credit),
    signed(body.closing),
    "opening + debits − credits = closing",
  );
};

before(async () => {
  app = await startTestApp();
  dxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  masters = await loadMasters(dxb);

  // make sure every date used below falls in a financial year, even early in January
  const { FinancialYearModel } = await import("../../src/models/financialYear.model.ts");
  const lastYear = Number(today().slice(0, 4)) - 1;
  await FinancialYearModel.updateOne(
    { companyId: new app.mongoose.Types.ObjectId(app.companyId), code: String(lastYear) },
    {
      $setOnInsert: {
        name: `FY ${lastYear}`,
        startDate: new Date(Date.UTC(lastYear, 0, 1)),
        endDate: new Date(Date.UTC(lastYear, 11, 31)),
      },
    },
    { upsert: true },
  );

  const customer = masters.party("C002");
  const save = async (input: Record<string, unknown>) => {
    const res = await dxb.post("/vouchers", input);
    assert.equal(res.status, 201, JSON.stringify(res.body));
  };
  await save(workedExampleInvoice(masters, { partyId: customer, date: daysAgo(30) }));
  await save({
    type: "RV",
    date: daysAgo(20),
    partyId: customer,
    cashBankAccountId: masters.account("CASH"),
    amount: "600.00",
    post: true,
  });
  await save(workedExampleInvoice(masters, { partyId: customer, date: daysAgo(10) }));
  await save({
    type: "RV",
    date: daysAgo(5),
    partyId: customer,
    cashBankAccountId: masters.account("BANK"),
    amount: "2000.00",
    post: true,
  });
  await save(workedExampleInvoice(masters, { partyId: customer, date: today() }));
});

after(async () => {
  await app.close();
});

describe("party statement", () => {
  test("opening + rows = closing over the whole history", async () => {
    const res = await dxb.get(`/ledgers/parties/${masters.party("C002")}?limit=100`);
    assert.equal(res.status, 200);
    assert.equal(res.body.opening.amount, "0.00");
    assert.equal(res.body.rows.length, 5);
    checkStatement(res.body);
    // 3 × 1,566.83 − 600.00 − 2,000.00
    assert.deepEqual(res.body.closing, { amount: "2100.49", side: "Dr" });
  });

  test("with a from date, earlier rows become the opening balance", async () => {
    const res = await dxb.get(
      `/ledgers/parties/${masters.party("C002")}?from=${daysAgo(12)}&limit=100`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    // 1,566.83 − 600.00 before the period
    assert.deepEqual(res.body.opening, { amount: "966.83", side: "Dr" });
    assert.equal(res.body.rows.length, 3);
    checkStatement(res.body);
    assert.deepEqual(res.body.closing, { amount: "2100.49", side: "Dr" });
  });

  test("a short page still gets totals and closing for the whole period", async () => {
    const res = await dxb.get(`/ledgers/parties/${masters.party("C002")}?limit=2`);
    assert.equal(res.status, 200);
    assert.equal(res.body.rows.length, 2);
    assert.equal(res.body.pagination.total, 5);
    assert.deepEqual(res.body.closing, { amount: "2100.49", side: "Dr" });
    assert.equal(
      signed(res.body.opening) + toMinor(res.body.totals.debit) - toMinor(res.body.totals.credit),
      signed(res.body.closing),
    );
  });
});

describe("account statement", () => {
  test("the cash account: opening + rows = closing", async () => {
    const res = await dxb.get(
      `/ledgers/accounts/${masters.account("CASH")}?from=${daysAgo(25)}&limit=100`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    checkStatement(res.body);
    assert.deepEqual(res.body.closing, { amount: "600.00", side: "Dr" });
  });

  test("the customers control account matches the party's own statement", async () => {
    const account = await dxb.get(`/ledgers/accounts/${masters.account("CUSTOMERS")}?limit=100`);
    checkStatement(account.body);
    assert.deepEqual(account.body.closing, { amount: "2100.49", side: "Dr" });
  });
});
