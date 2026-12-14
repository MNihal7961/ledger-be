import type { CookieOptions, Request, Response } from "express";
import { env } from "../config/env.ts";

export const REFRESH_COOKIE_NAME = "refreshToken";

const baseOptions: CookieOptions = {
  httpOnly: true,
  secure: env.cookie.secure,
  sameSite: env.cookie.sameSite,
  path: "/api/auth",
  ...(env.cookie.domain ? { domain: env.cookie.domain } : {}),
};

export const setRefreshCookie = (
  res: Response,
  token: string,
  expiresAt: Date,
) => {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...baseOptions,
    expires: expiresAt,
  });
};

export const clearRefreshCookie = (res: Response) => {
  res.clearCookie(REFRESH_COOKIE_NAME, baseOptions);
};

export const readRefreshCookie = (req: Request): string | undefined => {
  const value: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === "string" && value ? value : undefined;
};
