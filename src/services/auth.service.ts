import mongoose, { Types } from "mongoose";
import { env } from "../config/env.ts";
import { RefreshSessionModel } from "../models/refreshSession.model.ts";
import { type UserStatus, UserModel } from "../models/user.model.ts";
import type { AuthContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { logger } from "../utils/logger.ts";
import {
  hashPassword,
  verifyAgainstDummy,
  verifyPassword,
} from "../utils/password.ts";
import {
  createRefreshToken,
  hashToken,
  parseRefreshToken,
  signAccessToken,
} from "../utils/token.ts";
import type {
  ChangePasswordInput,
  LoginInput,
} from "../validators/auth.validator.ts";
import { recordAuthEvent } from "./audit.service.ts";
import { getRoleAssignments } from "./permission.service.ts";
import { toPublicUser } from "./user.service.ts";

// If two requests refresh with the same token at once (e.g. two tabs), the one that loses
// the race within this window gets 409 instead of being treated as token reuse.
const CONCURRENT_REFRESH_GRACE_MS = 10_000;

export type ClientInfo = { userAgent: string | null; ipAddress: string | null };

const invalidRefreshToken = () =>
  new ApiError(401, "AUTH_REFRESH_TOKEN_INVALID", "Refresh token is invalid");
const sessionRevoked = () =>
  new ApiError(
    401,
    "AUTH_SESSION_REVOKED",
    "Session has been revoked. Please log in again.",
  );

const assertUserActive = (status: UserStatus) => {
  if (status === "inactive") {
    throw new ApiError(
      403,
      "AUTH_ACCOUNT_INACTIVE",
      "Your account is inactive. Contact an administrator.",
    );
  }
  if (status === "suspended") {
    throw new ApiError(
      403,
      "AUTH_ACCOUNT_SUSPENDED",
      "Your account is suspended. Contact an administrator.",
    );
  }
};

const refreshExpiry = (from: Date) =>
  new Date(from.getTime() + env.jwt.refreshExpiresInMs);

export const login = async (
  { email, password }: LoginInput,
  client: ClientInfo,
) => {
  const user = await UserModel.findOne({ email })
    .select("+passwordHash")
    .lean();
  const passwordMatches = user
    ? await verifyPassword(password, user.passwordHash)
    : await verifyAgainstDummy(password);
  if (!user || !passwordMatches) {
    await recordAuthEvent({
      action: "auth.login_failed",
      userId: user?._id ?? null,
      email,
      note: user ? "Wrong password" : "Unknown email",
      client,
    });
    throw new ApiError(
      401,
      "AUTH_INVALID_CREDENTIALS",
      "Invalid email or password",
    );
  }
  if (user.status !== "active") {
    await recordAuthEvent({
      action: "auth.login_failed",
      userId: user._id,
      email,
      note: `Account ${user.status}`,
      client,
    });
  }
  assertUserActive(user.status);

  const now = new Date();
  const sessionId = new Types.ObjectId();
  const refreshToken = createRefreshToken(sessionId.toString());
  const refreshTokenExpiresAt = refreshExpiry(now);

  await RefreshSessionModel.create({
    _id: sessionId,
    userId: user._id,
    tokenHash: refreshToken.hash,
    expiresAt: refreshTokenExpiresAt,
    userAgent: client.userAgent,
    ipAddress: client.ipAddress,
    lastUsedAt: now,
  });
  await UserModel.updateOne({ _id: user._id }, { $set: { lastLoginAt: now } });
  await recordAuthEvent({
    action: "auth.login",
    userId: user._id,
    email: user.email,
    client,
  });

  return {
    accessToken: signAccessToken({
      userId: user._id.toString(),
      sessionId: sessionId.toString(),
    }),
    expiresIn: env.jwt.accessExpiresInSec,
    refreshToken: refreshToken.token,
    refreshTokenExpiresAt,
    user: toPublicUser({ ...user, lastLoginAt: now }),
  };
};

// Called when the presented token didn't match an active session: works out why.
const rejectRefresh = async (
  sessionId: string,
  presentedHash: string,
  now: Date,
): Promise<never> => {
  const session = await RefreshSessionModel.findById(sessionId).lean();
  if (!session) throw invalidRefreshToken();
  if (session.revokedAt) throw sessionRevoked();
  if (session.expiresAt <= now) {
    throw new ApiError(
      401,
      "AUTH_REFRESH_TOKEN_EXPIRED",
      "Session has expired. Please log in again.",
    );
  }

  const lostConcurrentRefresh =
    session.previousTokenHash === presentedHash &&
    session.lastUsedAt != null &&
    now.getTime() - session.lastUsedAt.getTime() < CONCURRENT_REFRESH_GRACE_MS;
  if (lostConcurrentRefresh) {
    throw new ApiError(
      409,
      "AUTH_REFRESH_CONFLICT",
      "The session was just refreshed by another request. Retry with the latest refresh cookie.",
    );
  }

  // An older token of a live session was presented: it was copied before rotation, so the
  // session is treated as compromised and revoked for every holder.
  await RefreshSessionModel.updateOne(
    { _id: session._id, revokedAt: null },
    { $set: { revokedAt: now, revokedReason: "reuse_detected" } },
  );
  logger.warn(
    `Refresh token reuse detected: session ${sessionId} (user ${session.userId}) revoked`,
  );
  throw new ApiError(
    401,
    "AUTH_REFRESH_TOKEN_REUSED",
    "Refresh token was already used. Please log in again.",
  );
};

export const refresh = async (presentedToken: string | undefined) => {
  if (!presentedToken)
    throw new ApiError(
      401,
      "AUTH_REFRESH_TOKEN_MISSING",
      "Refresh token is missing",
    );
  const parsed = parseRefreshToken(presentedToken);
  if (!parsed) throw invalidRefreshToken();

  const now = new Date();
  const presentedHash = hashToken(presentedToken);
  const nextToken = createRefreshToken(parsed.sessionId);
  const refreshTokenExpiresAt = refreshExpiry(now);

  // Compare-and-swap: only a request holding the current token can rotate it, so two
  // concurrent refreshes can never both succeed.
  const session = await RefreshSessionModel.findOneAndUpdate(
    {
      _id: parsed.sessionId,
      tokenHash: presentedHash,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        tokenHash: nextToken.hash,
        previousTokenHash: presentedHash,
        expiresAt: refreshTokenExpiresAt,
        lastUsedAt: now,
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!session) return rejectRefresh(parsed.sessionId, presentedHash, now);

  const user = await UserModel.findById(session.userId).select("status").lean();
  if (!user || user.status !== "active") {
    await RefreshSessionModel.updateOne(
      { _id: session._id },
      { $set: { revokedAt: now, revokedReason: "user_inactive" } },
    );
    if (!user) throw invalidRefreshToken();
    assertUserActive(user.status);
  }

  return {
    accessToken: signAccessToken({
      userId: session.userId.toString(),
      sessionId: parsed.sessionId,
    }),
    expiresIn: env.jwt.accessExpiresInSec,
    refreshToken: nextToken.token,
    refreshTokenExpiresAt,
  };
};

const recordLogout = async (
  userId: Types.ObjectId | string,
  client: ClientInfo,
  note = "",
) => {
  const user = await UserModel.findById(userId).select("email").lean();
  await recordAuthEvent({
    action: "auth.logout",
    userId,
    email: user?.email ?? "",
    note,
    client,
  });
};

export const logout = async (
  presentedToken: string | undefined,
  client: ClientInfo,
) => {
  const parsed = presentedToken ? parseRefreshToken(presentedToken) : null;
  if (!presentedToken || !parsed) return;

  const session = await RefreshSessionModel.findOneAndUpdate(
    {
      _id: parsed.sessionId,
      tokenHash: hashToken(presentedToken),
      revokedAt: null,
    },
    { $set: { revokedAt: new Date(), revokedReason: "logout" } },
  )
    .select("userId")
    .lean();
  if (session) await recordLogout(session.userId, client);
};

export const logoutAll = async (userId: string, client: ClientInfo) => {
  const result = await RefreshSessionModel.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: "logout_all" } },
  );
  await recordLogout(userId, client, "All sessions");
  return { revokedSessions: result.modifiedCount };
};

export const changePassword = async (
  userId: string,
  { currentPassword, newPassword }: ChangePasswordInput,
) => {
  const user = await UserModel.findById(userId).select("+passwordHash").lean();
  if (!user)
    throw new ApiError(
      401,
      "AUTH_SESSION_INVALID",
      "Session is no longer valid. Please log in again.",
    );

  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new ApiError(
      400,
      "AUTH_INVALID_CURRENT_PASSWORD",
      "Current password is incorrect",
      {
        currentPassword: "Current password is incorrect",
      },
    );
  }

  const passwordHash = await hashPassword(newPassword);
  const now = new Date();

  // Password and session revocation commit together: no session survives a password change.
  await mongoose.connection.transaction(async (session) => {
    await UserModel.updateOne(
      { _id: user._id },
      { $set: { passwordHash } },
      { session },
    );
    await RefreshSessionModel.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: "password_changed" } },
      { session },
    );
  });
};

export const getCurrentUser = async (userId: string) => {
  const user = await UserModel.findById(userId).lean();
  if (!user)
    throw new ApiError(
      401,
      "AUTH_SESSION_INVALID",
      "Session is no longer valid. Please log in again.",
    );
  return { user: toPublicUser(user), roles: await getRoleAssignments(userId) };
};

// Access tokens are tied to a session: a revoked/expired session or a deactivated user
// invalidates the access token immediately instead of when it expires.
export const validateAccessSession = async ({
  userId,
  sessionId,
}: AuthContext) => {
  const session = await RefreshSessionModel.findById(sessionId)
    .select("userId revokedAt expiresAt")
    .lean();
  if (!session || !session.userId.equals(userId)) {
    throw new ApiError(
      401,
      "AUTH_SESSION_INVALID",
      "Session is no longer valid. Please log in again.",
    );
  }
  if (session.revokedAt) throw sessionRevoked();
  if (session.expiresAt <= new Date()) {
    throw new ApiError(
      401,
      "AUTH_SESSION_EXPIRED",
      "Session has expired. Please log in again.",
    );
  }

  const user = await UserModel.findById(userId).select("status").lean();
  if (!user)
    throw new ApiError(
      401,
      "AUTH_SESSION_INVALID",
      "Session is no longer valid. Please log in again.",
    );
  assertUserActive(user.status);
};
