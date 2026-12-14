import type { Request, Response } from "express";
import { getBranchContext } from "../middlewares/branch.middleware.ts";
import * as itemService from "../services/item.service.ts";
import {
  itemIdParamSchema,
  createItemSchema,
  listItemsQuerySchema,
  updateItemSchema,
} from "../validators/item.validator.ts";

const companyOf = (req: Request) => getBranchContext(req).companyId;

export const listItems = async (req: Request, res: Response) => {
  const query = listItemsQuerySchema.parse(req.query);
  res.json(await itemService.listItems(companyOf(req), query));
};

export const getItem = async (req: Request, res: Response) => {
  const { itemId } = itemIdParamSchema.parse(req.params);
  res.json(await itemService.getItem(companyOf(req), itemId));
};

export const createItem = async (req: Request, res: Response) => {
  const input = createItemSchema.parse(req.body ?? {});
  res.status(201).json(await itemService.createItem(companyOf(req), input));
};

export const updateItem = async (req: Request, res: Response) => {
  const { itemId } = itemIdParamSchema.parse(req.params);
  const input = updateItemSchema.parse(req.body ?? {});
  res.json(await itemService.updateItem(companyOf(req), itemId, input));
};
