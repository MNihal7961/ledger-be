import { env } from './config/env.ts';
import { connectDB } from './config/db.ts';
import app from './app.ts';

try {
  await connectDB();
  app.listen(env.port, () => {
    console.log(`Server running on http://localhost:${env.port}`);
  });
} catch (err) {
  console.error('Failed to connect to MongoDB:', err);
  process.exit(1);
}
