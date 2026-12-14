import { Router } from "express";
import * as taxController from "../controllers/tax.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission("master.view");
const manage = requirePermission("master.manage");

router.use(authenticate, requireBranchContext);

router.get("/", view, taxController.listTaxes);
router.post("/", manage, taxController.createTax);
router.get("/:taxId", view, taxController.getTax);
router.patch("/:taxId", manage, taxController.updateTax);

export default router;
