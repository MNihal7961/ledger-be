import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as taxService from "../services/tax.service.ts";
import {
  taxIdParamSchema,
  createTaxSchema,
  listTaxesQuerySchema,
  updateTaxSchema,
} from "../validators/tax.validator.ts";

const companyOf = (req: Request) => getBranchContext(req).companyId;

export const listTaxes = async (req: Request, res: Response) => {
  const query = listTaxesQuerySchema.parse(req.query);
  res.json({ taxes: await taxService.listTaxes(companyOf(req), query) });
};

export const getTax = async (req: Request, res: Response) => {
  const { taxId } = taxIdParamSchema.parse(req.params);
  res.json(await taxService.getTax(companyOf(req), taxId));
};

export const createTax = async (req: Request, res: Response) => {
  const input = createTaxSchema.parse(req.body ?? {});
  res.status(201).json(await taxService.createTax(companyOf(req), input));
};

export const updateTax = async (req: Request, res: Response) => {
  const { taxId } = taxIdParamSchema.parse(req.params);
  const input = updateTaxSchema.parse(req.body ?? {});
  res.json(await taxService.updateTax(companyOf(req), taxId, input));
};
