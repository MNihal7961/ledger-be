import type { Request, Response } from "express";
import { getActor } from "../middlewares/auth.middleware.ts";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as numberingService from "../services/numbering.service.ts";
import { assertPermission } from "../services/permission.service.ts";
import * as voucherService from "../services/voucher.service.ts";
import * as voucherListService from "../services/voucherList.service.ts";
import { voucherPdf } from "../services/voucherPdf.service.ts";
import {
  bulkPostSchema,
  cancelVoucherSchema,
  copyVoucherSchema,
  listVouchersQuerySchema,
  postVoucherSchema,
  previewNumberQuerySchema,
  voucherIdParamSchema,
  voucherInputSchema,
} from "../validators/voucher.validator.ts";

export const listVouchers = async (req: Request, res: Response) => {
  const query = listVouchersQuerySchema.parse(req.query);
  res.json(
    await voucherListService.listVouchers(
      getBranchContext(req),
      query,
      getActor(req).userId,
    ),
  );
};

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
  const actor = getActor(req);
  if (input.post) {
    await assertPermission(actor.userId, ctx.branchId, "voucher.post");
  }
  res.status(201).json(await voucherService.createVoucher(ctx, actor, input));
};

export const getVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  res.json(await voucherService.getVoucher(getBranchContext(req), voucherId));
};

export const getVoucherPdf = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  const { filename, pdf } = await voucherPdf(getBranchContext(req), voucherId);
  const disposition = req.query.download === "true" ? "attachment" : "inline";
  res
    .status(200)
    .type("application/pdf")
    .setHeader("Content-Disposition", `${disposition}; filename="${filename}"`)
    .setHeader("Cache-Control", "no-store")
    .send(pdf);
};

export const updateVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  const input = voucherInputSchema.parse(req.body);
  res.json(
    await voucherService.updateVoucher(
      getBranchContext(req),
      getActor(req),
      voucherId,
      input,
    ),
  );
};

export const postVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  const { version } = postVoucherSchema.parse(req.body ?? {});
  res.json(
    await voucherService.postVoucher(
      getBranchContext(req),
      getActor(req),
      voucherId,
      version,
    ),
  );
};

export const cancelVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  const body = cancelVoucherSchema.parse(req.body);
  res.json(
    await voucherService.cancelVoucher(
      getBranchContext(req),
      getActor(req),
      voucherId,
      body,
    ),
  );
};

export const deleteVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  await voucherService.deleteVoucher(
    getBranchContext(req),
    getActor(req),
    voucherId,
  );
  res.status(204).end();
};

export const copyVoucher = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  const { date } = copyVoucherSchema.parse(req.body ?? {});
  res
    .status(201)
    .json(
      await voucherService.copyVoucher(
        getBranchContext(req),
        getActor(req),
        voucherId,
        date,
      ),
    );
};

export const bulkPostVouchers = async (req: Request, res: Response) => {
  const { voucherIds } = bulkPostSchema.parse(req.body);
  res.json(
    await voucherService.bulkPostVouchers(
      getBranchContext(req),
      getActor(req),
      voucherIds,
    ),
  );
};
