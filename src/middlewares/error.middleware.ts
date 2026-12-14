import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ApiError, type ErrorFields } from "../utils/ApiError.ts";
import { logger } from "../utils/logger.ts";

type HttpError = Error & { status: number; type?: string };

const isClientError = (err: unknown): err is HttpError =>
  err instanceof Error &&
  "status" in err &&
  typeof err.status === "number" &&
  err.status < 500;

const sendError = (
  res: Response,
  status: number,
  code: string,
  message: string,
  fields: ErrorFields = {},
) => {
  res.status(status).json({ error: { code, message, fields } });
};

const toFieldErrors = (err: ZodError): ErrorFields => {
  const fields: ErrorFields = {};
  for (const issue of err.issues) {
    const path = issue.path.join(".") || "body";
    fields[path] ??= issue.message;
  }
  return fields;
};

export const notFound = (req: Request, res: Response) => {
  sendError(
    res,
    404,
    "NOT_FOUND",
    `Route not found: ${req.method} ${req.originalUrl}`,
  );
};

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof ApiError && err.status < 500) {
    sendError(res, err.status, err.code, err.message, err.fields);
    return;
  }

  if (err instanceof ZodError) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      toFieldErrors(err),
    );
    return;
  }

  // Express/body-parser errors. The request logger already records them, so return the
  // status without logging the request body.
  if (isClientError(err)) {
    if (err.type === "entity.parse.failed")
      sendError(res, 400, "INVALID_JSON", "Request body is not valid JSON");
    else if (err.type === "entity.too.large")
      sendError(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large");
    else sendError(res, err.status, "BAD_REQUEST", "Bad request");
    return;
  }

  logger.error(`${req.method} ${req.originalUrl} failed:`, err);
  sendError(
    res,
    500,
    "INTERNAL_SERVER_ERROR",
    "Something went wrong. Please try again later.",
  );
};
