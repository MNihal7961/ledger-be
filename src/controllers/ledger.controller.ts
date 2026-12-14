import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as ledgerService from "../services/ledger.service.ts";
import { accountIdParamSchema } from "../validators/account.validator.ts";
import {
  type LedgerQuery,
  ledgerQuerySchema,
} from "../validators/ledger.validator.ts";
import { partyIdParamSchema } from "../validators/party.validator.ts";
import { sendCsv } from "./report.controller.ts";

const parseQuery = (req: Request): LedgerQuery => {
  const query = ledgerQuerySchema.parse(req.query);
  return query.format === "csv"
    ? { ...query, page: 1, limit: ledgerService.STATEMENT_EXPORT_LIMIT }
    : query;
};

export const getAccountLedger = async (req: Request, res: Response) => {
  const { accountId } = accountIdParamSchema.parse(req.params);
  const query = parseQuery(req);
  const ledger = await ledgerService.getAccountLedger(
    getBranchContext(req),
    accountId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      `account-${ledger.account.code}`,
      ledgerService.statementCsv(ledger),
    );
  }
  res.json(ledger);
};

export const getPartyLedger = async (req: Request, res: Response) => {
  const { partyId } = partyIdParamSchema.parse(req.params);
  const query = parseQuery(req);
  const ledger = await ledgerService.getPartyLedger(
    getBranchContext(req),
    partyId,
    query,
  );
  if (query.format === "csv") {
    return sendCsv(
      res,
      `party-${ledger.party.code}`,
      ledgerService.statementCsv(ledger),
    );
  }
  res.json(ledger);
};
