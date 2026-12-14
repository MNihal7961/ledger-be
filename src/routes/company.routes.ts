import { Router } from "express";
import * as companyController from "../controllers/company.controller.ts";
import { authenticate } from "../middlewares/auth.middleware.ts";
import { requirePermission } from "../middlewares/permission.middleware.ts";

const router = Router();

router.use(authenticate, requirePermission("company.manage", "global"));

router.get("/", companyController.listCompanies);
router.post("/", companyController.createCompany);
router.get("/:companyId", companyController.getCompany);
router.patch("/:companyId", companyController.updateCompany);
router.get("/:companyId/branches", companyController.listBranches);
router.post("/:companyId/branches", companyController.createBranch);

export default router;
