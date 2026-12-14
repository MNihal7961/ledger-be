import { Router } from "express";
import authRoutes from "./auth.routes.ts";
import branchRoutes from "./branch.routes.ts";
import companyRoutes from "./company.routes.ts";
import permissionRoutes from "./permission.routes.ts";
import pingRoutes from "./ping.routes.ts";
import roleRoutes from "./role.routes.ts";
import userRoutes from "./user.routes.ts";

const router = Router();

router.use("/ping", pingRoutes);
router.use("/auth", authRoutes);
router.use("/permissions", permissionRoutes);
router.use("/roles", roleRoutes);
router.use("/companies", companyRoutes);
router.use("/branches", branchRoutes);
router.use("/users", userRoutes);

export default router;
