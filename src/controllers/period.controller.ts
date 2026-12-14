import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as periodService from "../services/period.service.ts";
import {
  checkDateQuerySchema,
  createFinancialYearSchema,
  financialYearIdParamSchema,
  setLockDateSchema,
  updateFinancialYearSchema,
} from "../validators/period.validator.ts";

const companyOf = (req: Request) => getBranchContext(req).companyId;

export const listFinancialYears = async (req: Request, res: Response) => {
  res.json({
    financialYears: await periodService.listFinancialYears(companyOf(req)),
  });
};

export const getFinancialYear = async (req: Request, res: Response) => {
  const { financialYearId } = financialYearIdParamSchema.parse(req.params);
  res.json(
    await periodService.getFinancialYear(companyOf(req), financialYearId),
  );
};

export const createFinancialYear = async (req: Request, res: Response) => {
  const input = createFinancialYearSchema.parse(req.body ?? {});
  res
    .status(201)
    .json(await periodService.createFinancialYear(companyOf(req), input));
};

export const updateFinancialYear = async (req: Request, res: Response) => {
  const { financialYearId } = financialYearIdParamSchema.parse(req.params);
  const input = updateFinancialYearSchema.parse(req.body ?? {});
  res.json(
    await periodService.updateFinancialYear(
      companyOf(req),
      financialYearId,
      input,
    ),
  );
};

export const getLockDate = async (req: Request, res: Response) => {
  res.json(await periodService.getLockDate(companyOf(req)));
};

export const setLockDate = async (req: Request, res: Response) => {
  const { lockDate } = setLockDateSchema.parse(req.body ?? {});
  res.json(await periodService.setLockDate(companyOf(req), lockDate));
};

export const checkDate = async (req: Request, res: Response) => {
  const { date } = checkDateQuerySchema.parse(req.query);
  res.json(await periodService.checkDate(companyOf(req), date));
};
