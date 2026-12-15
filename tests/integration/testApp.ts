// shared setup for the API tests: a throwaway MongoDB replica set (so transactions work),
// the seeded demo company, and the real Express app on a free port.
// the app's modules are imported only after the env points at the in-memory database,
// so a test can never reach the database in .env
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { MongoMemoryReplSet } from "mongodb-memory-server";

export const PASSWORD = "Test-password-123";
export const ADMIN_EMAIL = "admin@test.local";

type Json = Record<string, any>;

export interface ApiResponse {
  status: number;
  body: any;
}

export interface Client {
  get: (path: string) => Promise<ApiResponse>;
  post: (path: string, body?: Json) => Promise<ApiResponse>;
  put: (path: string, body?: Json) => Promise<ApiResponse>;
  patch: (path: string, body?: Json) => Promise<ApiResponse>;
  delete: (path: string) => Promise<ApiResponse>;
}

export const startTestApp = async () => {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const uri = replSet.getUri("ledger-test");
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) {
    throw new Error("Tests only run against the in-memory MongoDB");
  }

  // dotenv never overrides a variable that is already set
  process.env.MONG_DB_URI = uri;
  process.env.JWT_ACCESS_SECRET = "test-access-secret-that-is-long-enough-123";
  process.env.BCRYPT_SALT_ROUNDS = "4";
  process.env.NODE_ENV = "test";
  process.env.COOKIE_SECURE = "false";
  process.env.COOKIE_SAME_SITE = "lax";
  process.env.TRUST_PROXY = "false";

  const mongoose = (await import("mongoose")).default;
  await mongoose.connect(uri);

  const seed = await import("../../src/services/seed.service.ts");
  await seed.seedPermissionsAndRoles();
  await seed.seedAdmin({
    name: "Test Admin",
    email: ADMIN_EMAIL,
    password: PASSWORD,
  });
  const demo = await seed.seedDemoCompany();
  await seed.seedDemoUsers(PASSWORD, demo);

  const { default: app } = await import("../../src/app.ts");
  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  const request = async (
    method: string,
    path: string,
    token: string,
    branchId: string | null,
    body?: Json,
  ): Promise<ApiResponse> => {
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
    };
    if (branchId) headers["x-branch-id"] = branchId;
    if (body) headers["content-type"] = "application/json";
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? safeJson(text) : null };
  };

  const login = async (email: string, password = PASSWORD) => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const body = (await res.json()) as Json;
    if (res.status !== 200) {
      throw new Error(`Login failed for ${email}: ${JSON.stringify(body)}`);
    }
    return body.accessToken as string;
  };

  // a signed-in user working in one branch (or none, for company-wide routes)
  const as = async (email: string, branchId: string | null): Promise<Client> => {
    const token = await login(email);
    return {
      get: (path) => request("GET", path, token, branchId),
      post: (path, body) => request("POST", path, token, branchId, body ?? {}),
      put: (path, body) => request("PUT", path, token, branchId, body ?? {}),
      patch: (path, body) => request("PATCH", path, token, branchId, body ?? {}),
      delete: (path) => request("DELETE", path, token, branchId),
    };
  };

  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await replSet.stop();
  };

  return {
    baseUrl,
    branchIds: {
      DXB: demo.branchIds.DXB.toString(),
      AUH: demo.branchIds.AUH.toString(),
    },
    companyId: demo.companyId.toString(),
    mongoose,
    login,
    as,
    close,
  };
};

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;

// the seeded masters by code (masters are company-wide, so any branch works)
export const loadMasters = async (client: Client) => {
  const [parties, items, accounts] = await Promise.all([
    client.get("/parties?limit=100"),
    client.get("/items?limit=100"),
    client.get("/accounts?limit=100"),
  ]);
  const byCode = (list: Json[], code: string) => {
    const found = list.find((entry) => entry.code === code);
    if (!found) throw new Error(`Seed data has no ${code}`);
    return found.id as string;
  };
  const byKey = (key: string) => {
    const found = (accounts.body.accounts as Json[]).find(
      (account) => account.systemKey === key,
    );
    if (!found) throw new Error(`Seed data has no ${key} account`);
    return found.id as string;
  };
  return {
    party: (code: string) => byCode(parties.body.parties, code),
    item: (code: string) => byCode(items.body.items, code),
    account: byKey,
  };
};

export type Masters = Awaited<ReturnType<typeof loadMasters>>;

export const today = () => new Date().toISOString().slice(0, 10);

// the brief's worked example: Item A 10 × 125.50 less 5%, Item B 3 × 99.99, VAT 5%
export const workedExampleInvoice = (
  masters: Masters,
  extra: Json = {},
): Json => ({
  type: "SI",
  date: today(),
  partyId: masters.party("C001"),
  post: true,
  lines: [
    {
      itemId: masters.item("ITEM-A"),
      qty: "10",
      rate: "125.50",
      discountPercent: "5",
    },
    { itemId: masters.item("ITEM-B"), qty: "3", rate: "99.99" },
  ],
  ...extra,
});

// "1,566.83" or "566.83" → 56683 (integer fils, never float maths)
export const toMinor = (value: string) => {
  const [whole = "0", fraction = ""] = value.replace(/,/g, "").split(".");
  const sign = whole.startsWith("-") ? -1 : 1;
  return (
    sign *
    (Math.abs(Number(whole)) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2)))
  );
};

const safeJson = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
