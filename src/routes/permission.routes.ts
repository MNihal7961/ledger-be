import { Router } from "express";
import * as roleController from "../controllers/role.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.get(
  "/",
  authenticate,
  requirePermission("permission.manage", "global"),
  roleController.listPermissions,
);

export default router;
