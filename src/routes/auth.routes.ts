import { Router } from "express";
import * as authController from "../controllers/auth.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { csrfProtection } from "../middlewares/csrf.middleware.ts";

const router = Router();

router.post("/login", csrfProtection, authController.login);
router.post("/refresh", csrfProtection, authController.refresh);
router.post("/logout", csrfProtection, authController.logout);
router.post("/logout-all", authenticate, authController.logoutAll);
router.get("/me", authenticate, authController.me);
router.post("/change-password", authenticate, authController.changePassword);

export default router;
