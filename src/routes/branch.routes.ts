import { Router } from "express";
import * as branchController from "../controllers/branch.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const manage = requirePermission("company.manage", "global");

router.get("/mine", authenticate, branchController.listMine);
router.get("/:branchId", authenticate, manage, branchController.getBranch);
router.patch("/:branchId", authenticate, manage, branchController.updateBranch);

export default router;
