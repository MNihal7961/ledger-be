import type { Request, Response } from "express";
import { getAuth } from "../middlewares/auth.middleware.ts";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as numberingService from "../services/numbering.service.ts";
import { assertPermission } from "../services/permission.service.ts";
import * as voucherService from "../services/voucher.service.ts";
import {
  previewNumberQuerySchema,
  voucherIdParamSchema,
  voucherInputSchema,
} from "../validators/voucher.validator.ts";

export const previewNumber = async (req: Request, res: Response) => {
  const { type, date } = previewNumberQuerySchema.parse(req.query);
  res.json(
    await numberingService.previewNextNumber(getBranchContext(req), type, date),
  );
};

export const previewVoucher = async (req: Request, res: Response) => {
  const input = voucherInputSchema.parse(req.body);
  res.json(await voucherService.previewVoucher(getBranchContext(req), input));
};

export const createVoucher = async (req: Request, res: Response) => {
  const input = voucherInputSchema.parse(req.body);
  const ctx = getBranchContext(req);
  const { userId } = getAuth(req);
  if (input.post) await assertPermission(userId, ctx.branchId, "voucher.post");
  res.status(201).json(await voucherService.createVoucher(ctx, userId, input));
};

export const postVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  res.json(
    await voucherService.postVoucher(
      getBranchContext(req),
      getAuth(req).userId,
      voucherId,
    ),
  );
};

export const getVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  res.json(await voucherService.getVoucher(getBranchContext(req), voucherId));
};
