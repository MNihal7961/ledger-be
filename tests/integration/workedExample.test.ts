// required test 3: the brief's worked example gives exactly these numbers
//   Item A  10 × 125.50 = 1,255.00  less 5% = 62.75  net 1,192.25  VAT 59.61  total 1,251.86
//   Item B   3 ×  99.99 =   299.97  no discount      net   299.97  VAT 15.00  total   314.97
//   Invoice                                          net 1,492.22  VAT 74.61  total 1,566.83
// posting Dr Customer 1,566.83 / Cr Sales 1,492.22 / Cr VAT Output 74.61,
// and after a receipt of 1,000.00 the customer owes 566.83 Dr
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  ADMIN_EMAIL,
  type Client,
  type Masters,
  type TestApp,
  loadMasters,
  startTestApp,
  today,
  workedExampleInvoice,
} from "./testApp.ts";

let app: TestApp;
let dxb: Client;
let masters: Masters;

before(async () => {
  app = await startTestApp();
  dxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  masters = await loadMasters(dxb);
});

after(async () => {
  await app.close();
});

const expectLines = (lines: any[]) => {
  const [a, b] = lines;
  assert.deepEqual(
    { amount: a.amount, discount: a.discount, net: a.net, vat: a.vat, total: a.total },
    { amount: "1255.00", discount: "62.75", net: "1192.25", vat: "59.61", total: "1251.86" },
  );
  assert.deepEqual(
    { amount: b.amount, discount: b.discount, net: b.net, vat: b.vat, total: b.total },
    { amount: "299.97", discount: "0.00", net: "299.97", vat: "15.00", total: "314.97" },
  );
};

describe("worked example", () => {
  test("the preview gives the exact line and invoice figures", async () => {
    const res = await dxb.post("/vouchers/preview", workedExampleInvoice(masters));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    expectLines(res.body.voucher.lines);
    assert.equal(res.body.voucher.totals.net, "1492.22");
    assert.equal(res.body.voucher.totals.vat, "74.61");
    assert.equal(res.body.voucher.totals.total, "1566.83");
  });

  test("saving gives the same figures and posts Dr Customer / Cr Sales / Cr VAT Output", async () => {
    const res = await dxb.post("/vouchers", workedExampleInvoice(masters));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    expectLines(res.body.lines);
    assert.deepEqual(
      {
        net: res.body.totals.net,
        vat: res.body.totals.vat,
        roundOff: res.body.totals.roundOff,
        total: res.body.totals.total,
      },
      { net: "1492.22", vat: "74.61", roundOff: "0.00", total: "1566.83" },
    );

    const rows = res.body.ledger.rows.map((row: any) => ({
      account: row.account.name,
      debit: row.debit,
      credit: row.credit,
    }));
    assert.deepEqual(rows, [
      { account: "Customers", debit: "1566.83", credit: "0.00" },
      { account: "Sales", debit: "0.00", credit: "1492.22" },
      { account: "VAT Output", debit: "0.00", credit: "74.61" },
    ]);
  });

  test("after a receipt of 1,000.00 the customer balance is 566.83 Dr", async () => {
    const receipt = await dxb.post("/vouchers", {
      type: "RV",
      date: today(),
      partyId: masters.party("C001"),
      cashBankAccountId: masters.account("CASH"),
      amount: "1000.00",
      post: true,
    });
    assert.equal(receipt.status, 201, JSON.stringify(receipt.body));

    const statement = await dxb.get(`/ledgers/parties/${masters.party("C001")}`);
    assert.equal(statement.status, 200);
    assert.deepEqual(statement.body.closing, { amount: "566.83", side: "Dr" });
  });

  test("a round-off entered on the invoice is posted to the Round Off account", async () => {
    const res = await dxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { roundOff: "0.17" }),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.totals.total, "1567.00");
    const roundOff = res.body.ledger.rows.find(
      (row: any) => row.account.name === "Round Off",
    );
    assert.ok(roundOff, "a Round Off row is posted");
    assert.equal(roundOff.credit, "0.17");
    assert.equal(res.body.ledger.totalDebit, res.body.ledger.totalCredit);
  });
});
