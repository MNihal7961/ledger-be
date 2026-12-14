import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as numberingService from "../services/numbering.service.ts";
import { previewNumberQuerySchema } from "../validators/voucher.validator.ts";

export const previewNumber = async (req: Request, res: Response) => {
  const { type, date } = previewNumberQuerySchema.parse(req.query);
  res.json(
    await numberingService.previewNextNumber(getBranchContext(req), type, date),
  );
};
