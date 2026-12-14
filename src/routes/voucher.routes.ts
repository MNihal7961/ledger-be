import { Router } from "express";
import * as voucherController from "../controllers/voucher.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(authenticate, requireBranchContext);

router.get(
  "/next-number",
  requirePermission("voucher.create"),
  voucherController.previewNumber,
);
router.post(
  "/preview",
  requirePermission("voucher.create"),
  voucherController.previewVoucher,
);
router.post(
  "/",
  requirePermission("voucher.create"),
  voucherController.createVoucher,
);
router.post(
  "/:voucherId/post",
  requirePermission("voucher.post"),
  voucherController.postVoucher,
);
router.get(
  "/:voucherId",
  requirePermission("voucher.view"),
  voucherController.getVoucher,
);

export default router;
