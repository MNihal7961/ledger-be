import { Router } from "express";
import * as itemController from "../controllers/item.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission("master.view");
const manage = requirePermission("master.manage");

router.use(authenticate, requireBranchContext);

router.get("/", view, itemController.listItems);
router.post("/", manage, itemController.createItem);
router.get("/:itemId", view, itemController.getItem);
router.patch("/:itemId", manage, itemController.updateItem);

export default router;
