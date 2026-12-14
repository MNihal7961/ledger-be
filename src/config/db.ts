import mongoose from 'mongoose';
import { env } from './env.ts';

export const connectDB = async () => {
  await mongoose.connect(env.mongoUri);
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
};
