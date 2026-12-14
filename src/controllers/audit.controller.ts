import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as auditService from "../services/audit.service.ts";
import {
  exportAuditLogsQuerySchema,
  listAuditLogsQuerySchema,
} from "../validators/audit.validator.ts";
import { voucherIdParamSchema } from "../validators/voucher.validator.ts";

export const getVoucherHistory = async (req: Request, res: Response) => {
  const { voucherId } = voucherIdParamSchema.parse(req.params);
  res.json(
    await auditService.getVoucherHistory(getBranchContext(req), voucherId),
  );
};

export const listAuditLogs = async (req: Request, res: Response) => {
  const query = listAuditLogsQuerySchema.parse(req.query);
  res.json(await auditService.listAuditLogs(query));
};

export const exportAuditLogs = async (req: Request, res: Response) => {
  const query = exportAuditLogsQuerySchema.parse(req.query);
  const csv = await auditService.exportAuditLogsCsv(query);
  const today = new Date().toISOString().slice(0, 10);
  res
    .set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${today}.csv"`,
      "Cache-Control": "no-store",
    })
    .send(csv);
};
