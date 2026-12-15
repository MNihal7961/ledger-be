// required test 7: an audit row with before and after is written, and no API can change it.
// also: logins and failed logins are logged, and the model itself refuses changes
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
let dxb: Client;
let admin: Client;
let masters: Masters;

const historyOf = async (voucherId: string) => {
  const res = await dxb.get(`/vouchers/${voucherId}/history`);
  assert.equal(res.status, 200);
  return res.body.history as any[];
};

before(async () => {
  app = await startTestApp();
  dxb = await app.as(ADMIN_EMAIL, app.branchIds.DXB);
  admin = await app.as(ADMIN_EMAIL, null);
  masters = await loadMasters(dxb);
});

after(async () => {
  await app.close();
});

describe("audit rows", () => {
  test("create, edit and cancel each write a row with who, branch, IP, before and after", async () => {
    const saved = await dxb.post("/vouchers", workedExampleInvoice(masters));
    const edited = await dxb.put(
      `/vouchers/${saved.body.id}`,
      workedExampleInvoice(masters, {
        version: saved.body.version,
        narration: "Delivered in two loads",
      }),
    );
    assert.equal(edited.status, 200);
    await dxb.post(`/vouchers/${saved.body.id}/cancel`, { reason: "Order withdrawn" });

    const history = await historyOf(saved.body.id);
    const actions = history.map((row) => row.action);
    assert.ok(actions.includes("voucher.post"));
    assert.ok(actions.includes("voucher.update"));
    assert.ok(actions.includes("voucher.cancel"));

    for (const row of history) {
      assert.equal(row.user.email, ADMIN_EMAIL);
      assert.equal(row.branch.code, "DXB");
      assert.ok(row.ipAddress, "IP is kept");
      assert.ok(row.at);
    }

    const update = history.find((row) => row.action === "voucher.update");
    assert.equal(update.before.narration, "");
    assert.equal(update.after.narration, "Delivered in two loads");
    assert.ok(
      update.changes.some(
        (change: any) =>
          change.path === "narration" &&
          change.from === "" &&
          change.to === "Delivered in two loads",
      ),
      `changes list old → new: ${JSON.stringify(update.changes)}`,
    );

    const cancel = history.find((row) => row.action === "voucher.cancel");
    assert.equal(cancel.before.status, "posted");
    assert.equal(cancel.after.status, "cancelled");
    assert.equal(cancel.after.cancelReason, "Order withdrawn");
  });

  test("deleting a draft is logged with what was deleted", async () => {
    const draft = await dxb.post(
      "/vouchers",
      workedExampleInvoice(masters, { post: false }),
    );
    await dxb.delete(`/vouchers/${draft.body.id}`);

    const logs = await admin.get(`/audit-logs?action=voucher.delete&entityId=${draft.body.id}`);
    assert.equal(logs.status, 200, JSON.stringify(logs.body));
    assert.equal(logs.body.logs.length, 1);
  });

  test("logins and failed logins are logged", async () => {
    const failed = await fetch(`${app.baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: "wrong-password-1" }),
    });
    assert.equal(failed.status, 401);

    const logs = await admin.get("/audit-logs?action=auth.login_failed,auth.login");
    const actions = logs.body.logs.map((row: any) => row.action);
    assert.ok(actions.includes("auth.login_failed"));
    assert.ok(actions.includes("auth.login"));
  });
});

describe("audit rows can't be changed", () => {
  test("there is no API route that edits or deletes them", async () => {
    const logs = await admin.get("/audit-logs?limit=1");
    const id = logs.body.logs[0].id;

    for (const res of [
      await admin.post("/audit-logs", { action: "voucher.create" }),
      await admin.put(`/audit-logs/${id}`, { note: "changed" }),
      await admin.patch(`/audit-logs/${id}`, { note: "changed" }),
      await admin.delete(`/audit-logs/${id}`),
    ]) {
      assert.equal(res.status, 404);
    }

    const again = await admin.get("/audit-logs?limit=1");
    assert.deepEqual(again.body.logs[0], logs.body.logs[0]);
  });

  test("the model refuses updates and deletes even from inside the server", async () => {
    const { AuditLogModel } = await import("../../src/models/auditLog.model.ts");
    const row = await AuditLogModel.findOne();
    assert.ok(row);
    const before = await AuditLogModel.countDocuments();

    await assert.rejects(AuditLogModel.updateOne({ _id: row._id }, { note: "x" }));
    await assert.rejects(AuditLogModel.updateMany({}, { note: "x" }));
    await assert.rejects(AuditLogModel.findOneAndUpdate({ _id: row._id }, { note: "x" }));
    await assert.rejects(AuditLogModel.replaceOne({ _id: row._id }, {}));
    await assert.rejects(AuditLogModel.deleteOne({ _id: row._id }));
    await assert.rejects(AuditLogModel.deleteMany({}));
    await assert.rejects(AuditLogModel.findOneAndDelete({ _id: row._id }));
    row.set("note", "changed");
    await assert.rejects(row.save());

    assert.equal(await AuditLogModel.countDocuments(), before);
  });
});
