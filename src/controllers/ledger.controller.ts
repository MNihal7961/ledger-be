import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as ledgerService from "../services/ledger.service.ts";
import { accountIdParamSchema } from "../validators/account.validator.ts";
import { ledgerQuerySchema } from "../validators/ledger.validator.ts";
import { partyIdParamSchema } from "../validators/party.validator.ts";

export const getAccountLedger = async (req: Request, res: Response) => {
  const { accountId } = accountIdParamSchema.parse(req.params);
  const query = ledgerQuerySchema.parse(req.query);
  res.json(
    await ledgerService.getAccountLedger(
      getBranchContext(req),
      accountId,
      query,
    ),
  );
};

export const getPartyLedger = async (req: Request, res: Response) => {
  const { partyId } = partyIdParamSchema.parse(req.params);
  const query = ledgerQuerySchema.parse(req.query);
  res.json(
    await ledgerService.getPartyLedger(getBranchContext(req), partyId, query),
  );
};
