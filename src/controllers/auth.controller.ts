import type { Request, Response } from "express";
import { getAuth } from "../middlewares/auth.middleware.ts";
import * as authService from "../services/auth.service.ts";
import { ApiError } from "../utils/ApiError.ts";
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from "../utils/refreshCookie.ts";
import {
  changePasswordSchema,
  loginSchema,
} from "../validators/auth.validator.ts";

const clientInfo = (req: Request): authService.ClientInfo => ({
  userAgent: req.get("user-agent")?.slice(0, 512) ?? null,
  ipAddress: req.ip ?? null,
});

export const login = async (req: Request, res: Response) => {
  const input = loginSchema.parse(req.body ?? {});
  const result = await authService.login(input, clientInfo(req));

  setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
  res.set("Cache-Control", "no-store").json({
    accessToken: result.accessToken,
    tokenType: "Bearer",
    expiresIn: result.expiresIn,
    user: result.user,
  });
};

export const refresh = async (req: Request, res: Response) => {
  try {
    const result = await authService.refresh(readRefreshCookie(req));
    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    res.set("Cache-Control", "no-store").json({
      accessToken: result.accessToken,
      tokenType: "Bearer",
      expiresIn: result.expiresIn,
    });
  } catch (err) {
    // The cookie is unusable, except on 409 where the browser may already hold a newer one.
    if (err instanceof ApiError && err.status !== 409) clearRefreshCookie(res);
    throw err;
  }
};

export const logout = async (req: Request, res: Response) => {
  await authService.logout(readRefreshCookie(req), clientInfo(req));
  clearRefreshCookie(res);
  res.json({ message: "Logged out" });
};

export const logoutAll = async (req: Request, res: Response) => {
  const { revokedSessions } = await authService.logoutAll(
    getAuth(req).userId,
    clientInfo(req),
  );
  clearRefreshCookie(res);
  res.json({ message: "Logged out of all sessions", revokedSessions });
};

export const me = async (req: Request, res: Response) => {
  res.json(await authService.getCurrentUser(getAuth(req).userId));
};

export const changePassword = async (req: Request, res: Response) => {
  const input = changePasswordSchema.parse(req.body ?? {});
  await authService.changePassword(getAuth(req).userId, input);
  clearRefreshCookie(res);
  res.json({ message: "Password changed. Please log in again." });
};
