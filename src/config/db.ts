import mongoose from 'mongoose';
import { logger } from '../utils/logger.ts';
import { env } from './env.ts';

export const connectDB = async () => {
  await mongoose.connect(env.mongoUri);
  logger.info(`MongoDB connected: ${mongoose.connection.name}`);
};
