import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger.ts';

export const notFound = (req: Request, res: Response) => {
  res.status(404).json({ message: `Not found: ${req.method} ${req.originalUrl}` });
};

export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  logger.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ message: 'Internal server error' });
};
