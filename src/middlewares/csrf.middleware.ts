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

// Browsers send Origin on cross-origin POSTs; without it the caller isn't a browser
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
