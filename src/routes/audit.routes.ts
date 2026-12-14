import { Router } from "express";
import * as auditController from "../controllers/audit.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(authenticate, requirePermission("audit.view", "global"));

router.get("/", auditController.listAuditLogs);
router.get("/export", auditController.exportAuditLogs);

export default router;
