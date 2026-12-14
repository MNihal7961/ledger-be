import type { Request, Response } from "express";
import morgan from "morgan";
import { logger } from "../utils/logger.ts";

export const requestLogger = morgan<Request, Response>(
  ":remote-addr :method :url :status :res[content-length] - :response-time ms",
  {
    stream: { write: (line) => logger.http(line.trim()) },
    // Swagger UI loads several static files per page view; log the page, not its assets.
    skip: (req) => /^\/api-docs\/.+/.test(req.originalUrl),
  },
);
