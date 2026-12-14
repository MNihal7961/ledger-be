import { Router } from "express";
import * as roleController from "../controllers/role.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.get(
  "/",
  authenticate,
  requirePermission(["permission.manage", "user.manage"], "global"),
  roleController.listRoles,
);
router.put(
  "/:roleId/permissions",
  authenticate,
  requirePermission("permission.manage", "global"),
  roleController.updatePermissions,
);

export default router;
