import dotenv from "dotenv";

dotenv.config({ quiet: true });

const required = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required env variable: ${key}`);
  return value;
};

const DURATION_UNITS_MS = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

const durationMs = (key: string, fallback: string): number => {
  const raw = process.env[key] ?? fallback;
  const match = /^(\d+)(s|m|h|d)$/.exec(raw.trim());
  if (!match)
    throw new Error(`${key} must look like 30s, 15m, 12h or 7d (got "${raw}")`);
  return (
    Number(match[1]) *
    DURATION_UNITS_MS[match[2] as keyof typeof DURATION_UNITS_MS]
  );
};

const integer = (
  key: string,
  fallback: number,
  min: number,
  max: number,
): number => {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}`);
  }
  return value;
};

const nodeEnv = process.env.NODE_ENV ?? "development";
const isProduction = nodeEnv === "production";

const jwtAccessSecret = required("JWT_ACCESS_SECRET");
if (jwtAccessSecret.length < 32)
  throw new Error("JWT_ACCESS_SECRET must be at least 32 characters");

const SAME_SITE_VALUES = ["strict", "lax", "none"] as const;
const cookieSameSite = (
  process.env.COOKIE_SAME_SITE ?? "strict"
).toLowerCase() as (typeof SAME_SITE_VALUES)[number];
if (!SAME_SITE_VALUES.includes(cookieSameSite))
  throw new Error("COOKIE_SAME_SITE must be strict, lax or none");
const cookieSecure = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE === "true"
  : isProduction;
if (cookieSameSite === "none" && !cookieSecure) {
  throw new Error(
    "COOKIE_SAME_SITE=none requires COOKIE_SECURE=true (browsers reject it otherwise)",
  );
}

const trustProxy = (): boolean | number | string => {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw || raw === "false") return false;
  if (raw === "true") return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
};

export const env = {
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT ?? 4000),
  trustProxy: trustProxy(),
  mongoUri: required("MONG_DB_URI"),
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  jwt: {
    accessSecret: jwtAccessSecret,
    accessExpiresInSec: durationMs("JWT_ACCESS_EXPIRES_IN", "15m") / 1000,
    refreshExpiresInMs: durationMs("JWT_REFRESH_EXPIRES_IN", "7d"),
  },
  bcryptSaltRounds: integer("BCRYPT_SALT_ROUNDS", 12, 4, 15),
  cookie: {
    secure: cookieSecure,
    sameSite: cookieSameSite,
    domain: process.env.COOKIE_DOMAIN || undefined,
  },
};
