import { z } from "zod";
import { parseDateOnly } from "../utils/date.ts";
import { parseAmount, parseRate } from "../utils/money.ts";

export const objectIdSchema = (label: string) =>
  z
    .string({ error: `${label} id is required` })
    .regex(/^[a-f0-9]{24}$/i, `Invalid ${label} id`);

export const text = (max: number) => z.string().trim().max(max);

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const numberOrString = z.union([z.number(), z.string().trim()], {
  error: "Must be a number",
});

// "1234.5", "1234.50" or 1234.5 → 123450 (minor units). Up to 2 decimals, not negative.
export const amountSchema = numberOrString.transform((value, ctx) => {
  const minor = parseAmount(String(value));
  if (minor === null) {
    ctx.addIssue({
      code: "custom",
      message: "Enter an amount of 0 or more with up to 2 decimals",
    });
    return z.NEVER;
  }
  return minor;
});

export const percentSchema = numberOrString.transform((value, ctx) => {
  const text = String(value);
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text) || Number(text) > 100) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a percentage from 0 to 100 with up to 2 decimals",
    });
    return z.NEVER;
  }
  return Number(text);
});

export const booleanQuery = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

export const masterCodeSchema = (max: number) =>
  z
    .string({ error: "Code is required" })
    .trim()
    .toUpperCase()
    .regex(
      new RegExp(`^[A-Z0-9][A-Z0-9._-]{0,${max - 1}}$`),
      `Code must be 1–${max} letters, digits, dots, dashes or underscores`,
    );

export const dateOnlySchema = z
  .string({ error: "Date is required" })
  .trim()
  .transform((value, ctx) => {
    const date = parseDateOnly(value);
    if (!date) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid date as YYYY-MM-DD",
      });
      return z.NEVER;
    }
    return date;
  });

// Up to 3 decimals, more than 0.
export const quantitySchema = numberOrString.transform((value, ctx) => {
  const text = String(value);
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(text) || Number(text) <= 0) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a quantity above 0 with up to 3 decimals",
    });
    return z.NEVER;
  }
  return Number(text);
});

export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code such as USD");

export const rateSchema = numberOrString.transform((value, ctx) => {
  const micros = parseRate(String(value));
  if (micros === null) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a rate above 0 with up to 6 decimals",
    });
    return z.NEVER;
  }
  return micros;
});

// Like amountSchema but may be negative, e.g. "-0.05" → -5.
export const signedAmountSchema = numberOrString.transform((value, ctx) => {
  const text = String(value);
  const negative = text.startsWith("-");
  const minor = parseAmount(negative ? text.slice(1) : text);
  if (minor === null) {
    ctx.addIssue({
      code: "custom",
      message: "Enter an amount with up to 2 decimals",
    });
    return z.NEVER;
  }
  return negative ? -minor : minor;
});

export const csvOf = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .trim()
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1));
