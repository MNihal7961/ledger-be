import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "../config/db.ts";
import {
  seedAdmin,
  seedDemoCompany,
  seedDemoUsers,
  seedPermissionsAndRoles,
} from "../services/seed.service.ts";
import { logger } from "../utils/logger.ts";
import { emailSchema, passwordSchema } from "../validators/auth.validator.ts";

const seedEnv = z
  .object({
    SEED_ADMIN_NAME: z.string().trim().min(1).max(100).default("Administrator"),
    SEED_ADMIN_EMAIL: emailSchema,
    SEED_ADMIN_PASSWORD: passwordSchema,
    SEED_DEMO_PASSWORD: passwordSchema.optional(),
  })
  .safeParse(process.env);

if (!seedEnv.success) {
  for (const issue of seedEnv.error.issues)
    logger.error(`${issue.path.join(".")}: ${issue.message}`);
  process.exit(1);
}

try {
  await connectDB();
  await seedPermissionsAndRoles();
  logger.info("Permissions and default roles are up to date");

  const admin = await seedAdmin({
    name: seedEnv.data.SEED_ADMIN_NAME,
    email: seedEnv.data.SEED_ADMIN_EMAIL,
    password: seedEnv.data.SEED_ADMIN_PASSWORD,
  });
  logger.info(
    admin.userCreated
      ? `Admin user created: ${seedEnv.data.SEED_ADMIN_EMAIL}`
      : `Admin user already exists, password left unchanged: ${seedEnv.data.SEED_ADMIN_EMAIL}`,
  );
  if (!admin.hasGlobalAdminRole) {
    logger.warn(
      "This user already has a different or inactive global role; it was not changed",
    );
  }

  const demo = await seedDemoCompany();
  logger.info(
    "Demo company DEMO (branches DXB and AUH, financial years, chart of accounts, taxes, parties, items) is up to date",
  );

  if (seedEnv.data.SEED_DEMO_PASSWORD) {
    const users = await seedDemoUsers(seedEnv.data.SEED_DEMO_PASSWORD, demo);
    for (const user of users) {
      logger.info(
        user.created
          ? `Demo user created: ${user.email}`
          : `Demo user already exists, password left unchanged: ${user.email}`,
      );
    }
  } else {
    logger.warn("SEED_DEMO_PASSWORD is not set: demo users were skipped");
  }
} catch (error) {
  logger.error("Seed failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
