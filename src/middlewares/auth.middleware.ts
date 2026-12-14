import type { NextFunction, Request, Response } from "express";
import type { AuditActor, ClientInfo } from "../services/audit.service.ts";
import { validateAccessSession } from "../services/auth.service.ts";
import type { AuthContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { verifyAccessToken } from "../utils/token.ts";

export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const header = req.get("authorization");
  if (!header)
    throw new ApiError(401, "AUTH_TOKEN_MISSING", "Authentication required");

  const [scheme, token, ...rest] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token || rest.length > 0) {
    throw new ApiError(
      401,
      "AUTH_TOKEN_INVALID",
      'Authorization header must be "Bearer <token>"',
    );
  }

  const auth = verifyAccessToken(token);
  await validateAccessSession(auth);
  req.auth = auth;
  next();
};

export const getAuth = (req: Request): AuthContext => {
  if (!req.auth)
    throw new ApiError(401, "AUTH_TOKEN_MISSING", "Authentication required");
  return req.auth;
};

export const getClientInfo = (req: Request): ClientInfo => ({
  ipAddress: req.ip ?? null,
  userAgent: req.get("user-agent")?.slice(0, 512) ?? null,
});

export const getActor = (req: Request): AuditActor => ({
  userId: getAuth(req).userId,
  ...getClientInfo(req),
});
