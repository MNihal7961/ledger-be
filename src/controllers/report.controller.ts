import type { Request, Response } from "express";
import { getAuth } from "../middlewares/auth.middleware.ts";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as activity from "../services/activityReport.service.ts";
import * as dashboardService from "../services/dashboard.service.ts";
import * as financial from "../services/financialReport.service.ts";
import {
  ageingQuerySchema,
  balanceSheetQuerySchema,
  dashboardQuerySchema,
  dayBookQuerySchema,
  periodReportQuerySchema,
  trialBalanceQuerySchema,
} from "../validators/report.validator.ts";

export const sendCsv = (res: Response, name: string, csv: string) => {
  const today = new Date().toISOString().slice(0, 10);
  res
    .set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${today}.csv"`,
      "Cache-Control": "no-store",
    })
    .send(csv);
};

export const trialBalance = async (req: Request, res: Response) => {
  const query = trialBalanceQuerySchema.parse(req.query);
  const report = await financial.trialBalance(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(res, "trial-balance", financial.trialBalanceCsv(report));
  }
  res.json(report);
};

export const profitAndLoss = async (req: Request, res: Response) => {
  const query = periodReportQuerySchema.parse(req.query);
  const report = await financial.profitAndLoss(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(res, "profit-and-loss", financial.profitAndLossCsv(report));
  }
  res.json(report);
};

export const balanceSheet = async (req: Request, res: Response) => {
  const query = balanceSheetQuerySchema.parse(req.query);
  const report = await financial.balanceSheet(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(res, "balance-sheet", financial.balanceSheetCsv(report));
  }
  res.json(report);
};

export const dayBook = async (req: Request, res: Response) => {
  const query = dayBookQuerySchema.parse(req.query);
  const csv = query.format === "csv";
  const report = await activity.dayBook(
    getBranchContext(req),
    getAuth(req).userId,
    csv ? { ...query, page: 1, limit: activity.DAY_BOOK_EXPORT_LIMIT } : query,
  );
  if (csv) return sendCsv(res, "day-book", activity.dayBookCsv(report));
  res.json(report);
};

export const partyAgeing = async (req: Request, res: Response) => {
  const query = ageingQuerySchema.parse(req.query);
  const report = await activity.partyAgeing(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(res, "party-ageing", activity.partyAgeingCsv(report));
  }
  res.json(report);
};

export const vatReport = async (req: Request, res: Response) => {
  const query = periodReportQuerySchema.parse(req.query);
  const report = await activity.vatReport(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(res, "vat-report", activity.vatReportCsv(report));
  }
  res.json(report);
};

export const dashboard = async (req: Request, res: Response) => {
  const query = dashboardQuerySchema.parse(req.query);
  res.json(
    await dashboardService.dashboard(
      getBranchContext(req),
      getAuth(req).userId,
      query,
    ),
  );
};
