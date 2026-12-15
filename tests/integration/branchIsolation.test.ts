// required test 5: branch A can't read branch B's vouchers; masters are shared.
// company and branch always come from the server, never from the request body
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  ADMIN_EMAIL,
  PASSWORD,
  type Client,
  type Masters,
  type TestApp,
  loadMasters,
  startTestApp,
  workedExampleInvoice,
} from "./testApp.ts";

let app: TestApp;
let adminDxb: Client;
let adminAuh: Client;
let masters: Masters;
let dxbInvoiceId: string;

before(async () => {
  app = await startTestApp();
  adminDxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  adminAuh = await app.as(ADMIN_EMAIL, app.branchIds.AUH);
  masters = await loadMasters(adminDxb);
  const invoice = await adminDxb.post("/vouchers", workedExampleInvoice(masters));
  dxbInvoiceId = invoice.body.id;

  // a user with an Accountant role in Dubai only
  const admin = await app.as(ADMIN_EMAIL, null);
  const roles = await admin.get("/roles");
  const accountant = roles.body.roles.find((role: any) => role.name === "Accountant");
  const user = await admin.post("/users", {
    name: "Dubai Only",
    email: "dubai.only@test.local",
    password: PASSWORD,
  });
  assert.equal(user.status, 201, JSON.stringify(user.body));
  const userId = user.body.id ?? user.body.user?.id;
  const assigned = await admin.put(`/users/${userId}/roles`, {
    assignments: [{ branchId: app.branchIds.DXB, roleId: accountant.id }],
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
});

after(async () => {
  await app.close();
});

describe("branch isolation", () => {
  test("a voucher from Dubai can't be read while working in Abu Dhabi", async () => {
    assert.equal((await adminDxb.get(`/vouchers/${dxbInvoiceId}`)).status, 200);

    const read = await adminAuh.get(`/vouchers/${dxbInvoiceId}`);
    assert.equal(read.status, 404);
    assert.equal((await adminAuh.get(`/vouchers/${dxbInvoiceId}/history`)).status, 404);

    const list = await adminAuh.get("/vouchers?limit=100");
    assert.equal(list.status, 200);
    assert.equal(
      list.body.vouchers.some((voucher: any) => voucher.id === dxbInvoiceId),
      false,
    );
  });

  test("Abu Dhabi can't edit, cancel or delete a Dubai voucher", async () => {
    const edit = await adminAuh.put(
      `/vouchers/${dxbInvoiceId}`,
      workedExampleInvoice(masters, { version: 1, narration: "from AUH" }),
    );
    assert.equal(edit.status, 404);
    const cancel = await adminAuh.post(`/vouchers/${dxbInvoiceId}/cancel`, {
      reason: "from AUH",
    });
    assert.equal(cancel.status, 404);
    assert.equal((await adminAuh.delete(`/vouchers/${dxbInvoiceId}`)).status, 404);
  });

  test("Dubai's ledger rows don't show in Abu Dhabi's reports", async () => {
    const statement = await adminAuh.get(`/ledgers/parties/${masters.party("C001")}`);
    assert.equal(statement.status, 200);
    assert.equal(statement.body.rows.length, 0);
    assert.equal(statement.body.closing.amount, "0.00");

    const tb = await adminAuh.get("/reports/trial-balance");
    assert.equal(tb.body.totals.debit, "0.00");
  });

  test("a user with no role in a branch is refused there", async () => {
    const dubaiOnly = await app.as("dubai.only@test.local", app.branchIds.DXB);
    assert.equal((await dubaiOnly.get("/vouchers")).status, 200);

    const abuDhabi = await app.as("dubai.only@test.local", app.branchIds.AUH);
    assert.equal((await abuDhabi.get("/vouchers")).status, 403);
    assert.equal(
      (await abuDhabi.post("/vouchers", workedExampleInvoice(masters))).status,
      403,
    );
  });

  test("the branch and company can't be chosen in the request body", async () => {
    const res = await adminDxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { branchId: app.branchIds.AUH }),
    );
    assert.equal(res.status, 400);
    const withCompany = await adminDxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { companyId: app.companyId }),
    );
    assert.equal(withCompany.status, 400);
  });

  test("masters are shared: a party added from Dubai is used in Abu Dhabi", async () => {
    const created = await adminDxb.post("/parties", {
      type: "customer",
      code: "C900",
      name: "Shared Customer LLC",
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const partyId = created.body.id ?? created.body.party?.id;

    const fromAuh = await adminAuh.get("/parties?limit=100");
    assert.ok(fromAuh.body.parties.some((party: any) => party.id === partyId));

    const invoice = await adminAuh.post(
      "/vouchers",
      workedExampleInvoice(masters, { partyId }),
    );
    assert.equal(invoice.status, 201, JSON.stringify(invoice.body));
    assert.match(invoice.body.number, /^AUH-SI-/);

    // the same items and accounts on both sides
    const dxbItems = await adminDxb.get("/items?limit=100");
    const auhItems = await adminAuh.get("/items?limit=100");
    assert.deepEqual(
      dxbItems.body.items.map((item: any) => item.id),
      auhItems.body.items.map((item: any) => item.id),
    );
  });
});
