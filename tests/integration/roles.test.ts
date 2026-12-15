// required test 6: each role tested on 3 routes, including a different role per branch.
// seeded roles: the accountant is an Accountant in Dubai but only a Viewer in Abu Dhabi
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  ADMIN_EMAIL,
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

const newInvoice = async (client: Client) => {
  const res = await client.post("/vouchers", workedExampleInvoice(masters));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  app = await startTestApp();
  adminDxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  adminAuh = await app.as(ADMIN_EMAIL, app.branchIds.AUH);
  masters = await loadMasters(adminDxb);
});

after(async () => {
  await app.close();
});

describe("Admin", () => {
  test("posts vouchers, reads the audit trail and sets the lock date", async () => {
    assert.equal((await adminDxb.post("/vouchers", workedExampleInvoice(masters))).status, 201);

    const admin = await app.as(ADMIN_EMAIL, null);
    assert.equal((await admin.get("/audit-logs")).status, 200);

    const lock = await adminDxb.put("/periods/lock-date", { lockDate: null });
    assert.equal(lock.status, 200, JSON.stringify(lock.body));
  });
});

describe("Accountant in Dubai", () => {
  test("posts and cancels vouchers, but can't read the audit trail", async () => {
    const accountant = await app.as("accountant@ledger.com", app.branchIds.DXB);

    const posted = await accountant.post("/vouchers", workedExampleInvoice(masters));
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    assert.equal(posted.body.status, "posted");

    const cancelled = await accountant.post(`/vouchers/${posted.body.id}/cancel`, {
      reason: "Duplicate",
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));

    const accountantGlobal = await app.as("accountant@ledger.com", null);
    assert.equal((await accountantGlobal.get("/audit-logs")).status, 403);
  });
});

describe("the same accountant in Abu Dhabi, where they are a Viewer", () => {
  test("can list vouchers but can't create or cancel them", async () => {
    const accountant = await app.as("accountant@ledger.com", app.branchIds.AUH);
    const auhInvoice = await newInvoice(adminAuh);

    assert.equal((await accountant.get("/vouchers")).status, 200);
    assert.equal(
      (await accountant.post("/vouchers", workedExampleInvoice(masters))).status,
      403,
    );
    assert.equal(
      (
        await accountant.post(`/vouchers/${auhInvoice.id}/cancel`, {
          reason: "Not allowed here",
        })
      ).status,
      403,
    );
  });
});

describe("Clerk", () => {
  test("saves drafts, but can't post, cancel or read reports", async () => {
    const clerk = await app.as("clerk@ledger.com", app.branchIds.DXB);

    const draft = await clerk.post(
      "/vouchers",
      workedExampleInvoice(masters, { post: false }),
    );
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    assert.equal(draft.body.status, "draft");

    assert.equal(
      (await clerk.post(`/vouchers/${draft.body.id}/post`, { version: draft.body.version }))
        .status,
      403,
    );
    const posted = await newInvoice(adminDxb);
    assert.equal(
      (await clerk.post(`/vouchers/${posted.id}/cancel`, { reason: "Not mine" })).status,
      403,
    );
    assert.equal((await clerk.get("/reports/trial-balance")).status, 403);
  });

  // AI-REVIEW #1: the first Clerk role had voucher.edit, which edits posted vouchers
  test("can edit their own draft but not a posted voucher", async () => {
    const clerk = await app.as("clerk@ledger.com", app.branchIds.DXB);
    const draft = await clerk.post(
      "/vouchers",
      workedExampleInvoice(masters, { post: false }),
    );
    const editedDraft = await clerk.put(
      `/vouchers/${draft.body.id}`,
      workedExampleInvoice(masters, {
        post: false,
        version: draft.body.version,
        narration: "fixed a typo",
      }),
    );
    assert.equal(editedDraft.status, 200, JSON.stringify(editedDraft.body));

    const posted = await newInvoice(adminDxb);
    const editPosted = await clerk.put(
      `/vouchers/${posted.id}`,
      workedExampleInvoice(masters, { version: posted.version, narration: "changed" }),
    );
    assert.equal(editPosted.status, 403);
    const reread = await adminDxb.get(`/vouchers/${posted.id}`);
    assert.equal(reread.body.version, posted.version);
  });
});

// AI-REVIEW #2: a role in one branch must not reach company-wide settings
describe("Admin of one branch only", () => {
  test("can work in that branch but can't change what a role may do", async () => {
    const admin = await app.as(ADMIN_EMAIL, null);
    const roles = await admin.get("/roles");
    const adminRole = roles.body.roles.find((role: any) => role.name === "Admin");
    const viewerRole = roles.body.roles.find((role: any) => role.name === "Viewer");

    const user = await admin.post("/users", {
      name: "Dubai Admin",
      email: "dubai.admin@test.local",
      password: "Test-password-123",
    });
    const userId = user.body.id ?? user.body.user?.id;
    const assigned = await admin.put(`/users/${userId}/roles`, {
      assignments: [{ branchId: app.branchIds.DXB, roleId: adminRole.id }],
    });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

    const branchAdmin = await app.as("dubai.admin@test.local", app.branchIds.DXB);
    assert.equal(
      (await branchAdmin.post("/vouchers", workedExampleInvoice(masters))).status,
      201,
    );

    const escalate = await branchAdmin.put(`/roles/${viewerRole.id}/permissions`, {
      permissions: [...viewerRole.permissions, "voucher.create", "voucher.post"],
    });
    assert.equal(escalate.status, 403);
    const after = await admin.get("/roles");
    assert.deepEqual(
      after.body.roles.find((role: any) => role.name === "Viewer").permissions,
      viewerRole.permissions,
    );
  });
});

describe("Viewer", () => {
  test("reads vouchers and reports, but can't create or edit", async () => {
    const viewer = await app.as("viewer@ledger.com", app.branchIds.DXB);
    const posted = await newInvoice(adminDxb);

    assert.equal((await viewer.get(`/vouchers/${posted.id}`)).status, 200);
    assert.equal((await viewer.get("/reports/trial-balance")).status, 200);
    assert.equal(
      (await viewer.post("/vouchers", workedExampleInvoice(masters))).status,
      403,
    );
    assert.equal(
      (
        await viewer.put(
          `/vouchers/${posted.id}`,
          workedExampleInvoice(masters, { version: posted.version }),
        )
      ).status,
      403,
    );
  });
});

describe("permissions live in the database", () => {
  test("ticking a permission for a role takes effect on the next request", async () => {
    const admin = await app.as(ADMIN_EMAIL, null);
    const roles = await admin.get("/roles");
    const viewerRole = roles.body.roles.find((role: any) => role.name === "Viewer");
    const original: string[] = viewerRole.permissions;

    const viewer = await app.as("viewer@ledger.com", app.branchIds.DXB);
    const draft = () =>
      viewer.post("/vouchers", workedExampleInvoice(masters, { post: false }));
    assert.equal((await draft()).status, 403);

    try {
      const granted = await admin.put(`/roles/${viewerRole.id}/permissions`, {
        permissions: [...original, "voucher.create"],
      });
      assert.equal(granted.status, 200, JSON.stringify(granted.body));
      assert.equal((await draft()).status, 201);
    } finally {
      await admin.put(`/roles/${viewerRole.id}/permissions`, { permissions: original });
    }
    assert.equal((await draft()).status, 403);
  });
});
