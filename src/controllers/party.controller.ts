import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as partyService from "../services/party.service.ts";
import {
  partyIdParamSchema,
  createPartySchema,
  listPartiesQuerySchema,
  updatePartySchema,
} from "../validators/party.validator.ts";

const companyOf = (req: Request) => getBranchContext(req).companyId;

export const listParties = async (req: Request, res: Response) => {
  const query = listPartiesQuerySchema.parse(req.query);
  res.json(await partyService.listParties(companyOf(req), query));
};

export const getParty = async (req: Request, res: Response) => {
  const { partyId } = partyIdParamSchema.parse(req.params);
  res.json(await partyService.getParty(companyOf(req), partyId));
};

export const createParty = async (req: Request, res: Response) => {
  const input = createPartySchema.parse(req.body ?? {});
  res.status(201).json(await partyService.createParty(companyOf(req), input));
};

export const updateParty = async (req: Request, res: Response) => {
  const { partyId } = partyIdParamSchema.parse(req.params);
  const input = updatePartySchema.parse(req.body ?? {});
  res.json(await partyService.updateParty(companyOf(req), partyId, input));
};
