import winston from 'winston';
import { env } from '../config/env.ts';

const { combine, timestamp, errors, colorize, printf, json } = winston.format;

const isProduction = env.nodeEnv === 'production';

const consoleFormat = combine(
  colorize(),
  printf(({ timestamp, level, message, stack }) =>
    `${timestamp} ${level}: ${message}${stack ? `\n${stack}` : ''}`,
  ),
);

export const logger = winston.createLogger({
  // "http" is where request logs go; "debug" also shows debug logs in development.
  level: isProduction ? 'http' : 'debug',
  format: combine(timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }), errors({ stack: true })),
  transports: [
    new winston.transports.Console({ format: isProduction ? json() : consoleFormat }),
    new winston.transports.File({ filename: 'logs/error.log', level: 'error', format: json() }),
    new winston.transports.File({ filename: 'logs/combined.log', format: json() }),
  ],
});
