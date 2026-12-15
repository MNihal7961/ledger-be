import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { env } from "../config/env.ts";
import { ApiError } from "./ApiError.ts";

export type AccessTokenPayload = { userId: string; sessionId: string };

export const signAccessToken = ({
  userId,
  sessionId,
}: AccessTokenPayload): string =>
  jwt.sign({ sid: sessionId }, env.jwt.accessSecret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: env.jwt.accessExpiresInSec,
  });

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.jwt.accessSecret, {
      algorithms: ["HS256"],
    });
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new ApiError(401, "AUTH_TOKEN_EXPIRED", "Access token has expired");
    }
    throw new ApiError(401, "AUTH_TOKEN_INVALID", "Access token is invalid");
  }

  const userId = typeof payload === "object" ? payload.sub : undefined;
  const sessionId = typeof payload === "object" ? payload.sid : undefined;
  if (
    !Types.ObjectId.isValid(userId ?? "") ||
    typeof sessionId !== "string" ||
    !Types.ObjectId.isValid(sessionId)
  ) {
    throw new ApiError(401, "AUTH_TOKEN_INVALID", "Access token is invalid");
  }
  return { userId: userId as string, sessionId };
};

const REFRESH_TOKEN_PATTERN = /^([a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/;

export const createRefreshToken = (sessionId: string) => {
  const token = `${sessionId}.${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashToken(token) };
};

export const parseRefreshToken = (
  token: string,
): { sessionId: string } | null => {
  const match = REFRESH_TOKEN_PATTERN.exec(token);
  return match?.[1] ? { sessionId: match[1] } : null;
};

export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");
