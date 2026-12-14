import { type InferSchemaType, Schema, model } from "mongoose";

export const SESSION_REVOKE_REASONS = [
  "logout",
  "logout_all",
  "password_changed",
  "reuse_detected",
  "user_inactive",
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

const refreshSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    tokenHash: { type: String, required: true, unique: true },
    // Hash of the token this one replaced; lets a concurrent refresh be told apart from reuse.
    previousTokenHash: { type: String, default: null },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: {
      type: String,
      enum: SESSION_REVOKE_REASONS,
      default: null,
    },
    userAgent: { type: String, default: null },
    ipAddress: { type: String, default: null },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshSessionSchema.index({ userId: 1, revokedAt: 1 });

export type RefreshSession = InferSchemaType<typeof refreshSessionSchema>;

export const RefreshSessionModel = model(
  "RefreshSession",
  refreshSessionSchema,
);
