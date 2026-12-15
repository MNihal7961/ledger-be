// required test 1: 20 parallel saves give unique, continuous numbers.
// also: preview takes no number, a failed save takes no number, drafts get theirs
// only when posted, edit keeps the number, and the client can't send one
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
let auh: Client;
let masters: Masters;
// one of the 20 invoices from the first test, used again by the rollback test
let anInvoiceId: string;

const year = () => today().slice(0, 4);
const number = (branch: string, type: string, seq: number) =>
  `${branch}-${type}-${year()}-${String(seq).padStart(5, "0")}`;

const journal = (debit: string, credit: string) => ({
  type: "JV",
  date: today(),
  post: true,
  entries: [
    { accountId: masters.account("CASH"), debit },
    { accountId: masters.account("CAPITAL"), credit },
  ],
});

before(async () => {
  app = await startTestApp();
  dxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  auh = await app.as(ADMIN_EMAIL, app.branchIds.AUH);
  masters = await loadMasters(dxb);
});

after(async () => {
  await app.close();
});

describe("voucher numbering", () => {
  test("20 saves at the same moment get 20 different numbers with no gaps", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        dxb.post("/vouchers", workedExampleInvoice(masters)),
      ),
    );

    for (const res of results) assert.equal(res.status, 201, JSON.stringify(res.body));
    anInvoiceId = results[0]!.body.id;
    const numbers = results.map((res) => res.body.number as string).sort();
    assert.equal(new Set(numbers).size, 20, "every number is unique");
    assert.deepEqual(
      numbers,
      Array.from({ length: 20 }, (_, i) => number("DXB", "SI", i + 1)),
      "numbers run 00001 to 00020 with no gaps",
    );
  });

  test("a save that fails after taking its number gives the number back", async () => {
    // over-allocating an invoice fails inside the transaction, after the number is
    // taken, so only a rollback keeps the sequence free of gaps
    const receipt = (allocate: boolean) => ({
      type: "RV",
      date: today(),
      partyId: masters.party("C001"),
      cashBankAccountId: masters.account("CASH"),
      amount: "5000.00",
      post: true,
      allocations: allocate
        ? [{ invoiceId: anInvoiceId, amount: "5000.00" }]
        : [],
    });

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        dxb.post("/vouchers", receipt(i % 2 === 1)),
      ),
    );

    const saved = results.filter((res) => res.status === 201);
    const failed = results.filter((res) => res.status !== 201);
    assert.equal(saved.length, 10);
    assert.equal(failed.length, 10);
    for (const res of failed) {
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, "ALLOCATION_EXCEEDS_OUTSTANDING");
    }
    assert.deepEqual(
      saved.map((res) => res.body.number as string).sort(),
      Array.from({ length: 10 }, (_, i) => number("DXB", "RV", i + 1)),
    );
  });

  test("rejected saves running alongside good ones leave no gaps", async () => {
    // even indexes are balanced journals; odd ones are rejected as unbalanced
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        dxb.post(
          "/vouchers",
          i % 2 === 0 ? journal("100.00", "100.00") : journal("100.00", "99.00"),
        ),
      ),
    );

    const saved = results.filter((res) => res.status === 201);
    const failed = results.filter((res) => res.status !== 201);
    assert.equal(saved.length, 10);
    assert.equal(failed.length, 10);
    for (const res of failed) assert.equal(res.status, 400);
    assert.deepEqual(
      saved.map((res) => res.body.number as string).sort(),
      Array.from({ length: 10 }, (_, i) => number("DXB", "JV", i + 1)),
    );
  });

  test("the preview endpoints never take a number", async () => {
    const before = await dxb.get(`/vouchers/next-number?type=SI&date=${today()}`);
    assert.equal(before.status, 200);

    for (let i = 0; i < 3; i += 1) {
      const preview = await dxb.post("/vouchers/preview", workedExampleInvoice(masters));
      assert.equal(preview.status, 200, JSON.stringify(preview.body));
      await dxb.get(`/vouchers/next-number?type=SI&date=${today()}`);
    }

    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    assert.equal(saved.body.number, number("DXB", "SI", 21));
    assert.equal(JSON.stringify(before.body).includes(number("DXB", "SI", 21)), true);
  });

  test("a draft has no number until it is posted, and then takes the next one", async () => {
    const draft = await dxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { post: false }),
    );
    assert.equal(draft.status, 201);
    assert.equal(draft.body.status, "draft");
    assert.equal(draft.body.number, null);

    // a posted voucher saved after the draft takes 22, the draft gets 23 when posted
    const posted = await dxb.post("/vouchers", workedExampleInvoice(masters));
    assert.equal(posted.body.number, number("DXB", "SI", 22));

    const post = await dxb.post(`/vouchers/${draft.body.id}/post`, {
      version: draft.body.version,
    });
    assert.equal(post.status, 200, JSON.stringify(post.body));
    assert.equal(post.body.number, number("DXB", "SI", 23));
  });

  test("deleting a draft uses no number", async () => {
    const draft = await dxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { post: false }),
    );
    const removed = await dxb.delete(`/vouchers/${draft.body.id}`);
    assert.equal(removed.status, 204);

    const next = await dxb.post("/vouchers", workedExampleInvoice(masters));
    assert.equal(next.body.number, number("DXB", "SI", 24));
  });

  test("editing a posted voucher keeps its number", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const edited = await dxb.put(
      `/vouchers/${saved.body.id}`,
      workedExampleInvoice(masters, {
        version: saved.body.version,
        narration: "edited",
      }),
    );
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.number, saved.body.number);
    assert.equal(edited.body.version, saved.body.version + 1);
  });

  test("the client can't send or change a number", async () => {
    const sent = await dxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { number: "DXB-SI-2026-99999" }),
    );
    assert.equal(sent.status, 400);

    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const changed = await dxb.put(
      `/vouchers/${saved.body.id}`,
      workedExampleInvoice(masters, {
        version: saved.body.version,
        number: "DXB-SI-2026-99999",
      }),
    );
    assert.equal(changed.status, 400);
    const reread = await dxb.get(`/vouchers/${saved.body.id}`);
    assert.equal(reread.body.number, saved.body.number);
  });

  test("each branch and type has its own counter", async () => {
    const first = await auh.post("/vouchers", workedExampleInvoice(masters));
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.number, number("AUH", "SI", 1));
  });
});
