import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger.ts';

type HttpError = Error & { status: number };

const isClientError = (err: unknown): err is HttpError =>
  err instanceof Error && 'status' in err && typeof err.status === 'number' && err.status < 500;

export const notFound = (req: Request, res: Response) => {
  res.status(404).json({ message: `Not found: ${req.method} ${req.originalUrl}` });
};

export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  // 4xx errors from Express/body-parser (bad JSON, payload too large, ...): the request
  // logger already records them, so return the status without logging the request body.
  if (isClientError(err)) {
    res.status(err.status).json({ message: err.message });
    return;
  }

  logger.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ message: 'Internal server error' });
};
