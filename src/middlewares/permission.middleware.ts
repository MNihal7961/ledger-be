import type { NextFunction, Request, Response } from "express";
import type { PermissionKey } from "../config/permissions.ts";
import { getPermissionKeys } from "../services/permission.service.ts";
import { ApiError } from "../utils/ApiError.ts";
import { getAuth } from "./auth.middleware.ts";

export const BRANCH_HEADER = "X-Branch-Id";

// The branch the request acts on. Without it only the user's global roles apply.
export const getActiveBranchId = (req: Request): string | undefined => {
  const value = req.get(BRANCH_HEADER)?.trim();
  if (!value) return undefined;
  if (!/^[a-f0-9]{24}$/i.test(value)) {
    throw new ApiError(
      400,
      "INVALID_BRANCH_ID",
      `${BRANCH_HEADER} must be a valid branch id`,
      {
        branchId: "Invalid branch id",
      },
    );
  }
  return value.toLowerCase();
};

type PermissionScope = "branch" | "global";

// Use after `authenticate`: router.post('/vouchers', authenticate, requirePermission('voucher.create'), ...)
// scope 'global' ignores X-Branch-Id, for company-wide data such as roles and permissions.
// An array means any one of the permissions is enough.
export const requirePermission =
  (
    permission: PermissionKey | PermissionKey[],
    scope: PermissionScope = "branch",
  ) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    const { userId } = getAuth(req);
    const branchId = scope === "branch" ? getActiveBranchId(req) : undefined;
    const permissions = await getPermissionKeys(userId, branchId);
    const accepted = Array.isArray(permission) ? permission : [permission];
    if (!accepted.some((key) => permissions.has(key))) {
      throw new ApiError(
        403,
        "AUTH_PERMISSION_DENIED",
        `You do not have the "${accepted.join('" or "')}" permission`,
      );
    }
    next();
  };
