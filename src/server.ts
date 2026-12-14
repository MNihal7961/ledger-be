import { env } from "./config/env.ts";
import { connectDB } from "./config/db.ts";
import { logger } from "./utils/logger.ts";
import app from "./app.ts";

try {
  await connectDB();
  app.listen(env.port, () => {
    logger.info(`Server running on http://localhost:${env.port}`);
  });
} catch (err) {
  logger.error("Failed to connect to MongoDB:", err);
  process.exit(1);
}
