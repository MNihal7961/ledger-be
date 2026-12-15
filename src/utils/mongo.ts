import { mongo } from "mongoose";
import { ApiError } from "./ApiError.ts";

export const duplicateKeyFields = (error: unknown): string[] | null => {
  if (!(error instanceof mongo.MongoServerError) || error.code !== 11000) {
    return null;
  }
  return Object.keys(error.keyPattern ?? {});
};

export const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const toConflict = (
  error: unknown,
  conflicts: Record<string, { code: string; message: string }>,
) => {
  const fields = duplicateKeyFields(error);
  if (!fields) return error;
  for (const [field, { code, message }] of Object.entries(conflicts)) {
    if (fields.includes(field)) {
      return new ApiError(409, code, message, { [field]: "Already in use" });
    }
  }
  return error;
};

export const pageInfo = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});
