import { Router } from "express";
import * as periodController from "../controllers/period.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission("period.view");
const manage = requirePermission("period.manage");

router.use(authenticate, requireBranchContext);

router.get("/lock-date", view, periodController.getLockDate);
router.put("/lock-date", manage, periodController.setLockDate);
router.get(
  "/check",
  requirePermission(["period.view", "voucher.create"]),
  periodController.checkDate,
);

export default router;
