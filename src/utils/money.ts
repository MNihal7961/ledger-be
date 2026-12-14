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
