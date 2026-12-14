import { Router } from "express";
import * as accountController from "../controllers/account.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission("master.view");
const manage = requirePermission("master.manage");

router.use(authenticate, requireBranchContext);

router.get("/", view, accountController.listAccounts);
router.post("/", manage, accountController.createAccount);
router.get("/:accountId", view, accountController.getAccount);
router.patch("/:accountId", manage, accountController.updateAccount);

export default router;
