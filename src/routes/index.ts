import { Router } from "express";
import authRoutes from "./auth.routes.ts";
import permissionRoutes from "./permission.routes.ts";
import pingRoutes from "./ping.routes.ts";
import roleRoutes from "./role.routes.ts";

const router = Router();

router.use("/ping", pingRoutes);
router.use("/auth", authRoutes);
router.use("/permissions", permissionRoutes);
router.use("/roles", roleRoutes);

export default router;
