import { mongo } from "mongoose";
import { ApiError } from "./ApiError.ts";

export const duplicateKeyFields = (err: unknown): string[] | null => {
  if (!(err instanceof mongo.MongoServerError) || err.code !== 11000) {
    return null;
  }
  return Object.keys(err.keyPattern ?? {});
};

export const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Maps a unique-index violation to a 409 for the first field listed in `conflicts`.
export const toConflict = (
  err: unknown,
  conflicts: Record<string, { code: string; message: string }>,
) => {
  const fields = duplicateKeyFields(err);
  if (!fields) return err;
  for (const [field, { code, message }] of Object.entries(conflicts)) {
    if (fields.includes(field)) {
      return new ApiError(409, code, message, { [field]: "Already in use" });
    }
  }
  return err;
};

export const pageInfo = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});
