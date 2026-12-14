import { Router } from "express";
import accountRoutes from "./account.routes.ts";
import auditRoutes from "./audit.routes.ts";
import authRoutes from "./auth.routes.ts";
import branchRoutes from "./branch.routes.ts";
import companyRoutes from "./company.routes.ts";
import financialYearRoutes from "./financialYear.routes.ts";
import itemRoutes from "./item.routes.ts";
import ledgerRoutes from "./ledger.routes.ts";
import partyRoutes from "./party.routes.ts";
import periodRoutes from "./period.routes.ts";
import permissionRoutes from "./permission.routes.ts";
import pingRoutes from "./ping.routes.ts";
import roleRoutes from "./role.routes.ts";
import taxRoutes from "./tax.routes.ts";
import userRoutes from "./user.routes.ts";
import voucherRoutes from "./voucher.routes.ts";

const router = Router();

router.use("/ping", pingRoutes);
router.use("/auth", authRoutes);
router.use("/permissions", permissionRoutes);
router.use("/roles", roleRoutes);
router.use("/companies", companyRoutes);
router.use("/branches", branchRoutes);
router.use("/users", userRoutes);
router.use("/accounts", accountRoutes);
router.use("/parties", partyRoutes);
router.use("/items", itemRoutes);
router.use("/taxes", taxRoutes);
router.use("/financial-years", financialYearRoutes);
router.use("/periods", periodRoutes);
router.use("/vouchers", voucherRoutes);
router.use("/ledgers", ledgerRoutes);
router.use("/audit-logs", auditRoutes);

export default router;
