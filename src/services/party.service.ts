import type { Types } from "mongoose";
import { CompanyModel } from "../models/company.model.ts";
import { type Party, PartyModel } from "../models/party.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatAmount } from "../utils/money.ts";
import { escapeRegex, pageInfo, toConflict } from "../utils/mongo.ts";
import type {
  CreatePartyInput,
  ListPartiesQuery,
  UpdatePartyInput,
} from "../validators/party.validator.ts";

const PARTY_FIELDS =
  "type code name email phone address trn currency creditLimit isActive createdAt updatedAt";

const baseCurrencyOf = async (companyId: string) => {
  const company = await CompanyModel.findById(companyId)
    .select("baseCurrency")
    .lean();
  return company?.baseCurrency ?? "AED";
};

const toPartyView = (
  party: Party & { _id: Types.ObjectId },
  baseCurrency: string,
) => ({
  id: party._id.toString(),
  type: party.type,
  code: party.code,
  name: party.name,
  email: party.email,
  phone: party.phone,
  address: party.address,
  trn: party.trn,
  currency: party.currency ?? baseCurrency,
  creditLimit:
    party.creditLimit == null ? null : formatAmount(party.creditLimit),
  isActive: party.isActive,
  createdAt: party.createdAt,
  updatedAt: party.updatedAt,
});

const partyNotFound = () =>
  new ApiError(404, "PARTY_NOT_FOUND", "Party not found");

export const listParties = async (
  companyId: string,
  { page, limit, type, isActive, search }: ListPartiesQuery,
) => {
  const filter: Record<string, unknown> = { companyId };
  if (type) filter.type = type;
  if (isActive !== undefined) filter.isActive = isActive;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ code: pattern }, { name: pattern }, { email: pattern }];
  }

  const [parties, total, baseCurrency] = await Promise.all([
    PartyModel.find(filter)
      .select(PARTY_FIELDS)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PartyModel.countDocuments(filter),
    baseCurrencyOf(companyId),
  ]);
  return {
    parties: parties.map((party) => toPartyView(party, baseCurrency)),
    pagination: pageInfo(page, limit, total),
  };
};

export const getParty = async (companyId: string, partyId: string) => {
  const party = await PartyModel.findOne({ _id: partyId, companyId })
    .select(PARTY_FIELDS)
    .lean();
  if (!party) throw partyNotFound();
  return toPartyView(party, await baseCurrencyOf(companyId));
};

export const createParty = async (
  companyId: string,
  input: CreatePartyInput,
) => {
  const baseCurrency = await baseCurrencyOf(companyId);
  try {
    const party = await PartyModel.create({
      ...input,
      currency: input.currency ?? baseCurrency,
      companyId,
    });
    return toPartyView(party.toObject(), baseCurrency);
  } catch (error) {
    throw toConflict(error, {
      code: {
        code: "PARTY_CODE_TAKEN",
        message: "Party code is already in use",
      },
    });
  }
};

export const updateParty = async (
  companyId: string,
  partyId: string,
  input: UpdatePartyInput,
) => {
  const result = await PartyModel.updateOne(
    { _id: partyId, companyId },
    { $set: input },
    { runValidators: true },
  );
  if (result.matchedCount === 0) throw partyNotFound();
  return getParty(companyId, partyId);
};
