import { Router } from "express";
import * as roleController from "../controllers/role.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(authenticate, requirePermission("permission.manage", "global"));

router.get("/", roleController.listRoles);
router.put("/:roleId/permissions", roleController.updatePermissions);

export default router;
