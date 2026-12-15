import { Router } from "express";
import * as reportController from "../controllers/report.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(
  authenticate,
  requireBranchContext,
  requirePermission("report.view"),
);

router.get("/dashboard", reportController.dashboard);
router.get("/trial-balance", reportController.trialBalance);
router.get("/profit-and-loss", reportController.profitAndLoss);
router.get("/balance-sheet", reportController.balanceSheet);
router.get("/day-book", reportController.dayBook);
router.get("/party-ageing", reportController.partyAgeing);
router.get("/vat", reportController.vatReport);

export default router;
