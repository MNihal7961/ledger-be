import { z } from "zod";

export const objectIdSchema = (label: string) =>
  z
    .string({ error: `${label} id is required` })
    .regex(/^[a-f0-9]{24}$/i, `Invalid ${label} id`);

export const text = (max: number) => z.string().trim().max(max);

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
