import { mongo } from "mongoose";

export const duplicateKeyFields = (err: unknown): string[] | null => {
  if (!(err instanceof mongo.MongoServerError) || err.code !== 11000) {
    return null;
  }
  return Object.keys(err.keyPattern ?? {});
};

export const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
