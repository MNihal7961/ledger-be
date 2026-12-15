// the one error format, { error: { code, message, fields } }, with the right status codes.
// AI-REVIEW #6: malformed JSON used to come back as a 500 and log the raw body,
// which for a login holds the password
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import { ADMIN_EMAIL, type TestApp, startTestApp } from "./testApp.ts";

let app: TestApp;

before(async () => {
  app = await startTestApp();
});

after(async () => {
  await app.close();
});

const send = (path: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${app.baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });

describe("error responses", () => {
  test("malformed JSON is a 400 INVALID_JSON, not a server error", async () => {
    const res = await send("/auth/login", '{"email": "a@b.c", "password": "Secret-123", ');
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.error.code, "INVALID_JSON");
    assert.equal(typeof body.error.message, "string");
  });

  test("a password in a malformed body never reaches the error log", async () => {
    const marker = "Never-Log-This-9f3a";
    await send("/auth/login", `{"email": "a@b.c", "password": "${marker}"`);
    const log = await readFile(new URL("../../logs/error.log", import.meta.url), "utf8").catch(
      () => "",
    );
    assert.equal(log.includes(marker), false);
  });

  test("validation errors name each field", async () => {
    const res = await send("/auth/login", JSON.stringify({ email: "not-an-email" }));
    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.error.code, "VALIDATION_ERROR");
    assert.ok(body.error.fields.email);
    assert.ok(body.error.fields.password);
  });

  test("wrong password is 401, no token is 401, missing branch is 400", async () => {
    const wrong = await send(
      "/auth/login",
      JSON.stringify({ email: ADMIN_EMAIL, password: "Wrong-password-1" }),
    );
    assert.equal(wrong.status, 401);

    const noToken = await fetch(`${app.baseUrl}/vouchers`);
    assert.equal(noToken.status, 401);
    assert.ok(((await noToken.json()) as any).error.code);

    const admin = await app.as(ADMIN_EMAIL, null);
    const noBranch = await admin.get("/vouchers");
    assert.equal(noBranch.status, 400);
    assert.equal(noBranch.body.error.code, "BRANCH_REQUIRED");
    assert.ok(noBranch.body.error.fields.branchId);
  });

  test("an unknown route is a 404 in the same format", async () => {
    const res = await fetch(`${app.baseUrl}/no-such-route`);
    assert.equal(res.status, 404);
    assert.ok(((await res.json()) as any).error.code);
  });
});
