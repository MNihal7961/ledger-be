// required test 4: editing a posted voucher doesn't double its ledger rows; cancel reverses them.
// also the rules around them: a reason to cancel, delete only drafts, the version check,
// the lock date, and an invoice with a linked receipt can't be cancelled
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

const rowsOf = async (voucherId: string) => {
  const { Types } = app.mongoose;
  return app.mongoose.connection
    .collection("ledgerentries")
    .find({ voucherId: new Types.ObjectId(voucherId) })
    .toArray();
};

// net movement per account, in fils
const netByAccount = (rows: Awaited<ReturnType<typeof rowsOf>>) => {
  const net = new Map<string, number>();
  for (const row of rows) {
    const key = String(row.accountId);
    net.set(key, (net.get(key) ?? 0) + row.debit - row.credit);
  }
  return net;
};

before(async () => {
  app = await startTestApp();
  dxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  masters = await loadMasters(dxb);
});

after(async () => {
  await app.close();
});

describe("edit a posted voucher", () => {
  test("replaces its ledger rows instead of adding to them, keeps the number, bumps the version", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    assert.equal((await rowsOf(saved.body.id)).length, 3);

    let current = saved.body;
    for (const qty of ["4", "9", "2"]) {
      const edited = await dxb.put(
        `/vouchers/${current.id}`,
        workedExampleInvoice(masters, {
          version: current.version,
          lines: [{ itemId: masters.item("ITEM-B"), qty, rate: "99.99" }],
        }),
      );
      assert.equal(edited.status, 200, JSON.stringify(edited.body));
      current = edited.body;
    }

    assert.equal(current.number, saved.body.number);
    assert.equal(current.version, saved.body.version + 3);
    assert.equal(current.totals.total, "209.98"); // 2 × 99.99 + 5% VAT

    const rows = await rowsOf(current.id);
    assert.equal(rows.length, 3, "still one set of rows, not four");
    const debit = rows.reduce((sum, row) => sum + row.debit, 0);
    const credit = rows.reduce((sum, row) => sum + row.credit, 0);
    assert.equal(debit, 20_998);
    assert.equal(credit, 20_998);
  });

  test("an edit with an old version is refused", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const first = await dxb.put(
      `/vouchers/${saved.body.id}`,
      workedExampleInvoice(masters, { version: saved.body.version, narration: "first" }),
    );
    assert.equal(first.status, 200);

    const stale = await dxb.put(
      `/vouchers/${saved.body.id}`,
      workedExampleInvoice(masters, { version: saved.body.version, narration: "stale" }),
    );
    assert.equal(stale.status, 409);
  });

  test("nothing dated on or before the lock date can be posted or edited", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const lock = await dxb.put("/periods/lock-date", { lockDate: today() });
    assert.equal(lock.status, 200, JSON.stringify(lock.body));

    try {
      const edit = await dxb.put(
        `/vouchers/${saved.body.id}`,
        workedExampleInvoice(masters, { version: saved.body.version, narration: "late" }),
      );
      assert.ok(edit.status >= 400 && edit.status < 500, `edit got ${edit.status}`);

      const post = await dxb.post("/vouchers", workedExampleInvoice(masters));
      assert.ok(post.status >= 400 && post.status < 500, `post got ${post.status}`);
    } finally {
      await dxb.put("/periods/lock-date", { lockDate: null });
    }
  });
});

describe("cancel a posted voucher", () => {
  test("adds reversing rows so every account nets to zero, and keeps the number", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const cancelled = await dxb.post(`/vouchers/${saved.body.id}/cancel`, {
      reason: "Customer returned the order",
      version: saved.body.version,
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal(cancelled.body.number, saved.body.number);

    const rows = await rowsOf(saved.body.id);
    assert.equal(rows.filter((row) => row.isReversal).length, 3);
    assert.equal(rows.filter((row) => !row.isReversal).length, 3);
    for (const [account, net] of netByAccount(rows)) {
      assert.equal(net, 0, `account ${account} nets to zero`);
    }

    // the customer owes nothing for it any more
    const statement = await dxb.get(`/ledgers/parties/${masters.party("C001")}`);
    const invoiceRows = statement.body.rows.filter(
      (row: any) => row.voucherId === saved.body.id,
    );
    assert.equal(invoiceRows.length, 2);
  });

  test("needs a reason", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const res = await dxb.post(`/vouchers/${saved.body.id}/cancel`, {
      version: saved.body.version,
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.reason);
  });

  test("an invoice with a linked receipt can't be cancelled until the receipt is unlinked", async () => {
    const invoice = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const receiptInput = {
      type: "RV",
      date: today(),
      partyId: masters.party("C001"),
      cashBankAccountId: masters.account("BANK"),
      amount: "1000.00",
      post: true,
      allocations: [{ invoiceId: invoice.body.id, amount: "1000.00" }],
    };
    const receipt = await dxb.post("/vouchers", receiptInput);
    assert.equal(receipt.status, 201, JSON.stringify(receipt.body));

    const refused = await dxb.post(`/vouchers/${invoice.body.id}/cancel`, {
      reason: "Wrong customer",
    });
    assert.equal(refused.status, 409);

    const unlinked = await dxb.put(`/vouchers/${receipt.body.id}`, {
      ...receiptInput,
      allocations: [],
      version: receipt.body.version,
    });
    assert.equal(unlinked.status, 200, JSON.stringify(unlinked.body));

    const allowed = await dxb.post(`/vouchers/${invoice.body.id}/cancel`, {
      reason: "Wrong customer",
    });
    assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
  });
});

describe("delete", () => {
  test("works on drafts only", async () => {
    const posted = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const refused = await dxb.delete(`/vouchers/${posted.body.id}`);
    assert.ok(refused.status >= 400 && refused.status < 500, `got ${refused.status}`);
    assert.equal((await dxb.get(`/vouchers/${posted.body.id}`)).status, 200);

    const draft = await dxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { post: false }),
    );
    assert.equal((await rowsOf(draft.body.id)).length, 0, "a draft posts no rows");
    const removed = await dxb.delete(`/vouchers/${draft.body.id}`);
    assert.equal(removed.status, 204);
    assert.equal((await dxb.get(`/vouchers/${draft.body.id}`)).status, 404);
  });
});
