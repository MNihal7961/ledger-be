import morgan from 'morgan';
import { logger } from '../utils/logger.ts';

export const requestLogger = morgan(
  ':remote-addr :method :url :status :res[content-length] - :response-time ms',
  { stream: { write: (line) => logger.http(line.trim()) } },
);
