import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.ts";
import { ApiError } from "../utils/ApiError.ts";

const isSameOrigin = (origin: string, host: string | undefined) => {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

// For endpoints authenticated by the refresh cookie. Browsers send Origin on every
// cross-origin POST, so a request from a site outside CORS_ORIGINS is rejected even though
// the browser attached the cookie. Requests without Origin come from non-browser clients.
export const csrfProtection = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const origin = req.get("origin");
  if (
    !origin ||
    env.corsOrigins.includes(origin) ||
    isSameOrigin(origin, req.get("host"))
  ) {
    next();
    return;
  }
  throw new ApiError(
    403,
    "AUTH_ORIGIN_NOT_ALLOWED",
    "Request origin is not allowed",
  );
};
