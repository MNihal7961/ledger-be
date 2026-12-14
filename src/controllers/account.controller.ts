import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as accountService from "../services/account.service.ts";
import {
  accountIdParamSchema,
  createAccountSchema,
  listAccountsQuerySchema,
  updateAccountSchema,
} from "../validators/account.validator.ts";

const companyOf = (req: Request) => getBranchContext(req).companyId;

export const listAccounts = async (req: Request, res: Response) => {
  const query = listAccountsQuerySchema.parse(req.query);
  res.json({
    accounts: await accountService.listAccounts(companyOf(req), query),
  });
};

export const getAccount = async (req: Request, res: Response) => {
  const { accountId } = accountIdParamSchema.parse(req.params);
  res.json(await accountService.getAccount(companyOf(req), accountId));
};

export const createAccount = async (req: Request, res: Response) => {
  const input = createAccountSchema.parse(req.body ?? {});
  res
    .status(201)
    .json(await accountService.createAccount(companyOf(req), input));
};

export const updateAccount = async (req: Request, res: Response) => {
  const { accountId } = accountIdParamSchema.parse(req.params);
  const input = updateAccountSchema.parse(req.body ?? {});
  res.json(
    await accountService.updateAccount(companyOf(req), accountId, input),
  );
};
