import { Router } from "express";
import * as auditController from "../controllers/audit.controller.ts";
import * as voucherController from "../controllers/voucher.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(authenticate, requireBranchContext);

router.get(
  "/",
  requirePermission("voucher.view"),
  voucherController.listVouchers,
);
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
  "/bulk-post",
  requirePermission("voucher.post"),
  voucherController.bulkPostVouchers,
);
router.post(
  "/",
  requirePermission("voucher.create"),
  voucherController.createVoucher,
);
router.get(
  "/:voucherId",
  requirePermission("voucher.view"),
  voucherController.getVoucher,
);
router.get(
  "/:voucherId/pdf",
  requirePermission("voucher.view"),
  voucherController.getVoucherPdf,
);
router.get(
  "/:voucherId/history",
  requirePermission("voucher.view"),
  auditController.getVoucherHistory,
);
router.put(
  "/:voucherId",
  requirePermission(["voucher.create", "voucher.edit"]),
  voucherController.updateVoucher,
);
router.delete(
  "/:voucherId",
  requirePermission("voucher.delete"),
  voucherController.deleteVoucher,
);
router.post(
  "/:voucherId/post",
  requirePermission("voucher.post"),
  voucherController.postVoucher,
);
router.post(
  "/:voucherId/cancel",
  requirePermission("voucher.cancel"),
  voucherController.cancelVoucher,
);
router.post(
  "/:voucherId/copy",
  requirePermission("voucher.create"),
  voucherController.copyVoucher,
);

export default router;
