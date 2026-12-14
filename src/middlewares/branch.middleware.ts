import type { NextFunction, Request, Response } from "express";
import { resolveBranchContext } from "../services/branch.service.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { getAuth } from "./auth.middleware.ts";
import { BRANCH_HEADER, getActiveBranchId } from "./permission.middleware.ts";

// For branch-wide data (vouchers, ledgers). Use after `authenticate`:
// router.use(authenticate, requireBranchContext); then requirePermission per route.
export const requireBranchContext = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const branchId = getActiveBranchId(req);
  if (!branchId) {
    throw new ApiError(
      400,
      "BRANCH_REQUIRED",
      `Select a branch: send the ${BRANCH_HEADER} header`,
      { branchId: "Branch is required" },
    );
  }
  req.branchContext = await resolveBranchContext(getAuth(req).userId, branchId);
  next();
};

export const getBranchContext = (req: Request): BranchContext => {
  if (!req.branchContext) {
    throw new Error("requireBranchContext must run before this handler");
  }
  return req.branchContext;
};
