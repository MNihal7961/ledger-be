import type { Request, Response } from "express";
import * as companyService from "../services/company.service.ts";
import {
  companyIdParamSchema,
  createBranchSchema,
  createCompanySchema,
  updateCompanySchema,
} from "../validators/company.validator.ts";

export const listCompanies = async (_req: Request, res: Response) => {
  res.json({ companies: await companyService.listCompanies() });
};

export const getCompany = async (req: Request, res: Response) => {
  const { companyId } = companyIdParamSchema.parse(req.params);
  res.json(await companyService.getCompany(companyId));
};

export const createCompany = async (req: Request, res: Response) => {
  const input = createCompanySchema.parse(req.body ?? {});
  res.status(201).json(await companyService.createCompany(input));
};

export const updateCompany = async (req: Request, res: Response) => {
  const { companyId } = companyIdParamSchema.parse(req.params);
  const input = updateCompanySchema.parse(req.body ?? {});
  res.json(await companyService.updateCompany(companyId, input));
};

export const listBranches = async (req: Request, res: Response) => {
  const { companyId } = companyIdParamSchema.parse(req.params);
  res.json({ branches: await companyService.listBranches(companyId) });
};

export const createBranch = async (req: Request, res: Response) => {
  const { companyId } = companyIdParamSchema.parse(req.params);
  const input = createBranchSchema.parse(req.body ?? {});
  res.status(201).json(await companyService.createBranch(companyId, input));
};
