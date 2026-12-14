import { Router } from "express";
import * as periodController from "../controllers/period.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission("period.view");
const manage = requirePermission("period.manage");

router.use(authenticate, requireBranchContext);

router.get("/", view, periodController.listFinancialYears);
router.post("/", manage, periodController.createFinancialYear);
router.get("/:financialYearId", view, periodController.getFinancialYear);
router.patch("/:financialYearId", manage, periodController.updateFinancialYear);

export default router;
