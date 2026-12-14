import { Router } from "express";
import * as partyController from "../controllers/party.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requireBranchContext } from "../middlewares/branch.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission("master.view");
const manage = requirePermission("master.manage");

router.use(authenticate, requireBranchContext);

router.get("/", view, partyController.listParties);
router.post("/", manage, partyController.createParty);
router.get("/:partyId", view, partyController.getParty);
router.patch("/:partyId", manage, partyController.updateParty);

export default router;
