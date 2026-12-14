import { z } from "zod";

export const objectIdSchema = (label: string) =>
  z
    .string({ error: `${label} id is required` })
    .regex(/^[a-f0-9]{24}$/i, `Invalid ${label} id`);

export const text = (max: number) => z.string().trim().max(max);
