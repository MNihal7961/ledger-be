import type { Types } from "mongoose";
import { type Item, ItemModel } from "../models/item.model.ts";
import { TaxModel } from "../models/tax.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatAmount } from "../utils/money.ts";
import { escapeRegex, pageInfo, toConflict } from "../utils/mongo.ts";
import type {
  CreateItemInput,
  ListItemsQuery,
  UpdateItemInput,
} from "../validators/item.validator.ts";

const ITEM_FIELDS =
  "code name unit price taxId description isActive createdAt updatedAt";

type TaxRef = { id: string; code: string; name: string; rate: number };

const toItemView = (
  item: Item & { _id: Types.ObjectId },
  taxById: Map<string, TaxRef>,
) => ({
  id: item._id.toString(),
  code: item.code,
  name: item.name,
  unit: item.unit,
  price: formatAmount(item.price),
  tax: taxById.get(item.taxId.toString()) ?? null,
  description: item.description,
  isActive: item.isActive,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

const loadTaxes = async (taxIds: Types.ObjectId[]) => {
  const taxes = await TaxModel.find({ _id: { $in: taxIds } })
    .select("code name rate")
    .lean();
  return new Map(
    taxes.map((tax) => [
      tax._id.toString(),
      {
        id: tax._id.toString(),
        code: tax.code,
        name: tax.name,
        rate: tax.rate,
      },
    ]),
  );
};

const itemNotFound = () =>
  new ApiError(404, "ITEM_NOT_FOUND", "Item not found");

const assertUsableTax = async (companyId: string, taxId: string) => {
  const tax = await TaxModel.findOne({ _id: taxId, companyId })
    .select("isActive")
    .lean();
  const problem = !tax
    ? "Tax not found"
    : !tax.isActive
      ? "Tax is inactive"
      : null;
  if (problem) {
    throw new ApiError(400, "VALIDATION_ERROR", "Request validation failed", {
      taxId: problem,
    });
  }
};

export const listItems = async (
  companyId: string,
  { page, limit, isActive, search }: ListItemsQuery,
) => {
  const filter: Record<string, unknown> = { companyId };
  if (isActive !== undefined) filter.isActive = isActive;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ code: pattern }, { name: pattern }];
  }

  const [items, total] = await Promise.all([
    ItemModel.find(filter)
      .select(ITEM_FIELDS)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ItemModel.countDocuments(filter),
  ]);
  const taxById = await loadTaxes(items.map((item) => item.taxId));
  return {
    items: items.map((item) => toItemView(item, taxById)),
    pagination: pageInfo(page, limit, total),
  };
};

export const getItem = async (companyId: string, itemId: string) => {
  const item = await ItemModel.findOne({ _id: itemId, companyId })
    .select(ITEM_FIELDS)
    .lean();
  if (!item) throw itemNotFound();
  return toItemView(item, await loadTaxes([item.taxId]));
};

export const createItem = async (companyId: string, input: CreateItemInput) => {
  await assertUsableTax(companyId, input.taxId);
  try {
    const item = await ItemModel.create({ ...input, companyId });
    return getItem(companyId, item._id.toString());
  } catch (error) {
    throw toConflict(error, {
      code: { code: "ITEM_CODE_TAKEN", message: "Item code is already in use" },
    });
  }
};

export const updateItem = async (
  companyId: string,
  itemId: string,
  input: UpdateItemInput,
) => {
  if (!(await ItemModel.exists({ _id: itemId, companyId })))
    throw itemNotFound();
  if (input.taxId) await assertUsableTax(companyId, input.taxId);

  await ItemModel.updateOne(
    { _id: itemId, companyId },
    { $set: input },
    { runValidators: true },
  );
  return getItem(companyId, itemId);
};
