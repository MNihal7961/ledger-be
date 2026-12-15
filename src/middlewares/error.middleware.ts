import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ApiError, type ErrorFields } from "../utils/ApiError.ts";
import { logger } from "../utils/logger.ts";

type HttpError = Error & { status: number; type?: string };

const isClientError = (error: unknown): error is HttpError =>
  error instanceof Error &&
  "status" in error &&
  typeof error.status === "number" &&
  error.status < 500;

const sendError = (
  res: Response,
  status: number,
  code: string,
  message: string,
  fields: ErrorFields = {},
) => {
  res.status(status).json({ error: { code, message, fields } });
};

const toFieldErrors = (error: ZodError): ErrorFields => {
  const fields: ErrorFields = {};
  for (const issue of error.issues) {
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
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError && error.status < 500) {
    sendError(res, error.status, error.code, error.message, error.fields);
    return;
  }

  if (error instanceof ZodError) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      toFieldErrors(error),
    );
    return;
  }

  // Express/body-parser errors are already logged by the request logger
  if (isClientError(error)) {
    if (error.type === "entity.parse.failed") {
      sendError(res, 400, "INVALID_JSON", "Request body is not valid JSON");
    } else if (error.type === "entity.too.large") {
      sendError(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large");
    } else {
      sendError(res, error.status, "BAD_REQUEST", "Bad request");
    }
    return;
  }

  logger.error(`${req.method} ${req.originalUrl} failed:`, error);
  sendError(
    res,
    500,
    "INTERNAL_SERVER_ERROR",
    "Something went wrong. Please try again later.",
  );
};
