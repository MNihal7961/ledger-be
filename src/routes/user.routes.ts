import { Router } from "express";
import * as userController from "../controllers/user.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

const view = requirePermission(["user.view", "user.manage"], "global");
const manage = requirePermission("user.manage", "global");

router.use(authenticate);

router.get("/", view, userController.listUsers);
router.post("/", manage, userController.createUser);
router.get("/:userId", view, userController.getUser);
router.patch("/:userId", manage, userController.updateUser);
router.put("/:userId/roles", manage, userController.setUserRoles);

export default router;
