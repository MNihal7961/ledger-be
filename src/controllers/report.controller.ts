import type { Request, Response } from "express";
import { getAuth } from "../middlewares/auth.middleware.ts";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as activityReportService from "../services/activityReport.service.ts";
import * as dashboardService from "../services/dashboard.service.ts";
import * as financialReportService from "../services/financialReport.service.ts";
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
  const report = await financialReportService.trialBalance(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      "trial-balance",
      financialReportService.trialBalanceCsv(report),
    );
  }
  res.json(report);
};

export const profitAndLoss = async (req: Request, res: Response) => {
  const query = periodReportQuerySchema.parse(req.query);
  const report = await financialReportService.profitAndLoss(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      "profit-and-loss",
      financialReportService.profitAndLossCsv(report),
    );
  }
  res.json(report);
};

export const balanceSheet = async (req: Request, res: Response) => {
  const query = balanceSheetQuerySchema.parse(req.query);
  const report = await financialReportService.balanceSheet(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      "balance-sheet",
      financialReportService.balanceSheetCsv(report),
    );
  }
  res.json(report);
};

export const dayBook = async (req: Request, res: Response) => {
  const query = dayBookQuerySchema.parse(req.query);
  const csv = query.format === "csv";
  const report = await activityReportService.dayBook(
    getBranchContext(req),
    getAuth(req).userId,
    csv
      ? {
          ...query,
          page: 1,
          limit: activityReportService.DAY_BOOK_EXPORT_LIMIT,
        }
      : query,
  );
  if (csv)
    return sendCsv(res, "day-book", activityReportService.dayBookCsv(report));
  res.json(report);
};

export const partyAgeing = async (req: Request, res: Response) => {
  const query = ageingQuerySchema.parse(req.query);
  const report = await activityReportService.partyAgeing(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      "party-ageing",
      activityReportService.partyAgeingCsv(report),
    );
  }
  res.json(report);
};

export const vatReport = async (req: Request, res: Response) => {
  const query = periodReportQuerySchema.parse(req.query);
  const report = await activityReportService.vatReport(
    getBranchContext(req),
    getAuth(req).userId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      "vat-report",
      activityReportService.vatReportCsv(report),
    );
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
