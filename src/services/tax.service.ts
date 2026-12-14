import type { Types } from "mongoose";
import { ItemModel } from "../models/item.model.ts";
import { type Tax, TaxModel } from "../models/tax.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { toConflict } from "../utils/mongo.ts";
import type {
  CreateTaxInput,
  ListTaxesQuery,
  UpdateTaxInput,
} from "../validators/tax.validator.ts";

const TAX_FIELDS = "code name rate isActive createdAt updatedAt";

export const toTaxView = (tax: Tax & { _id: Types.ObjectId }) => ({
  id: tax._id.toString(),
  code: tax.code,
  name: tax.name,
  rate: tax.rate,
  isActive: tax.isActive,
  createdAt: tax.createdAt,
  updatedAt: tax.updatedAt,
});

const taxNotFound = () => new ApiError(404, "TAX_NOT_FOUND", "Tax not found");

export const listTaxes = async (
  companyId: string,
  { isActive }: ListTaxesQuery,
) => {
  const filter: Record<string, unknown> = { companyId };
  if (isActive !== undefined) filter.isActive = isActive;
  const taxes = await TaxModel.find(filter)
    .select(TAX_FIELDS)
    .sort({ rate: -1, code: 1 })
    .lean();
  return taxes.map(toTaxView);
};

export const getTax = async (companyId: string, taxId: string) => {
  const tax = await TaxModel.findOne({ _id: taxId, companyId })
    .select(TAX_FIELDS)
    .lean();
  if (!tax) throw taxNotFound();
  return toTaxView(tax);
};

export const createTax = async (companyId: string, input: CreateTaxInput) => {
  try {
    const tax = await TaxModel.create({ ...input, companyId });
    return toTaxView(tax.toObject());
  } catch (err) {
    throw toConflict(err, {
      code: { code: "TAX_CODE_TAKEN", message: "Tax code is already in use" },
    });
  }
};

// The rate never changes: vouchers keep the rate they used, and a new rate is a new tax.
export const updateTax = async (
  companyId: string,
  taxId: string,
  input: UpdateTaxInput,
) => {
  if (!(await TaxModel.exists({ _id: taxId, companyId }))) throw taxNotFound();

  if (input.isActive === false) {
    const itemsUsingIt = await ItemModel.countDocuments({
      companyId,
      taxId,
      isActive: true,
    });
    if (itemsUsingIt > 0) {
      throw new ApiError(
        409,
        "TAX_IN_USE",
        `${itemsUsingIt} active item(s) use this tax. Move them to another tax first.`,
      );
    }
  }

  await TaxModel.updateOne(
    { _id: taxId, companyId },
    { $set: input },
    { runValidators: true },
  );
  return getTax(companyId, taxId);
};
