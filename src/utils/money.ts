// Money is stored as integer minor units (fils/cents) so it is never added as a float.

const AMOUNT_PATTERN = /^(\d{1,13})(?:\.(\d{1,2}))?$/;

export const parseAmount = (value: string): number | null => {
  const match = AMOUNT_PATTERN.exec(value);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
};

export const formatAmount = (minor: number): string => {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

export const formatBalance = (minor: number) => ({
  amount: formatAmount(Math.abs(minor)),
  side: minor > 0 ? ("Dr" as const) : minor < 0 ? ("Cr" as const) : null,
});

export const RATE_SCALE = 1_000_000;

const RATE_PATTERN = /^(\d{1,6})(?:\.(\d{1,6}))?$/;

export const parseRate = (value: string): number | null => {
  const match = RATE_PATTERN.exec(value);
  if (!match) return null;
  const micros =
    Number(match[1]) * RATE_SCALE + Number((match[2] ?? "").padEnd(6, "0"));
  return micros > 0 ? micros : null;
};

export const formatRate = (micros: number): string => {
  const whole = Math.trunc(micros / RATE_SCALE);
  const fraction = String(micros % RATE_SCALE)
    .padStart(6, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
};

export const toBase = (minor: number, micros: number): number => {
  const product = BigInt(minor) * BigInt(micros);
  const abs = product < 0n ? -product : product;
  const scale = BigInt(RATE_SCALE);
  const rounded = (abs * 2n + scale) / (scale * 2n);
  return Number(product < 0n ? -rounded : rounded);
};

export const fromBase = (minor: number, micros: number): number => {
  const numerator = BigInt(minor) * BigInt(RATE_SCALE);
  const denominator = BigInt(micros);
  return Number((numerator * 2n + denominator) / (denominator * 2n));
};
