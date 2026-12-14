import { Router } from "express";
import * as ledgerController from "../controllers/ledger.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(
  authenticate,
  requireBranchContext,
  requirePermission("report.view"),
);

router.get("/accounts/:accountId", ledgerController.getAccountLedger);
router.get("/parties/:partyId", ledgerController.getPartyLedger);

export default router;
