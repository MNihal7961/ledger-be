import type { Request, Response } from "express";
import { getAuth } from "../middlewares/auth.middleware.ts";
import * as branchService from "../services/branch.service.ts";
import * as companyService from "../services/company.service.ts";
import {
  branchIdParamSchema,
  updateBranchSchema,
} from "../validators/company.validator.ts";

export const listMine = async (req: Request, res: Response) => {
  res.json({
    branches: await branchService.listAccessibleBranches(getAuth(req).userId),
  });
};

export const getBranch = async (req: Request, res: Response) => {
  const { branchId } = branchIdParamSchema.parse(req.params);
  res.json(await companyService.getBranch(branchId));
};

export const updateBranch = async (req: Request, res: Response) => {
  const { branchId } = branchIdParamSchema.parse(req.params);
  const input = updateBranchSchema.parse(req.body ?? {});
  res.json(await companyService.updateBranch(branchId, input));
};
