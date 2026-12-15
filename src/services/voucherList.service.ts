import { type SortOrder, Types } from "mongoose";
import { VOUCHER_TYPES } from "../config/voucherTypes.ts";
import { PartyModel } from "../models/party.model.ts";
import { UserModel } from "../models/user.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount } from "../utils/money.ts";
import { escapeRegex, pageInfo } from "../utils/mongo.ts";
import type { ListVouchersQuery } from "../validators/voucher.validator.ts";
import { paymentStatusOf } from "./voucher.service.ts";

const INVOICE_TYPES = ["SI", "PI"] as const;

const PAYMENT_STATUS_FILTER = {
  unpaid: { settledAmount: { $in: [0, null] } },
  partly_paid: {
    settledAmount: { $gt: 0 },
    $expr: { $lt: ["$settledAmount", "$totals.total"] },
  },
  paid: { $expr: { $gte: ["$settledAmount", "$totals.total"] } },
} as const;

const SORT_FIELD = {
  date: "date",
  number: "number",
  total: "totals.total",
  createdAt: "createdAt",
} as const;

const LIST_FIELDS =
  "number type status date partyId reference narration totals currency baseTotals settledAmount createdBy updatedBy createdAt version";

export const listVouchers = async (
  ctx: BranchContext,
  query: ListVouchersQuery,
  userId: string,
) => {
  const filter: Record<string, unknown> = { branchId: ctx.branchId };

  if (query.type) filter.type = { $in: query.type };
  if (query.status) filter.status = { $in: query.status };
  if (query.partyId) filter.partyId = query.partyId;
  if (query.createdBy) filter.createdBy = query.createdBy;
  if (query.dateFrom || query.dateTo) {
    filter.date = {
      ...(query.dateFrom ? { $gte: query.dateFrom } : {}),
      ...(query.dateTo ? { $lte: query.dateTo } : {}),
    };
  }
  if (query.amountMin !== undefined || query.amountMax !== undefined) {
    filter["totals.total"] = {
      ...(query.amountMin !== undefined ? { $gte: query.amountMin } : {}),
      ...(query.amountMax !== undefined ? { $lte: query.amountMax } : {}),
    };
  }
  if (query.awaitingApproval) {
    const me = new Types.ObjectId(userId);
    filter.status = "draft";
    filter.$and = [{ createdBy: { $ne: me } }, { updatedBy: { $ne: me } }];
  }
  if (query.paymentStatus) {
    const types = query.type
      ? query.type.filter((type) =>
          (INVOICE_TYPES as readonly string[]).includes(type),
        )
      : [...INVOICE_TYPES];
    filter.type = { $in: types };
    filter.status = "posted";
    Object.assign(filter, PAYMENT_STATUS_FILTER[query.paymentStatus]);
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    const parties = await PartyModel.find({
      companyId: ctx.companyId,
      $or: [{ name: pattern }, { code: pattern }],
    })
      .select("_id")
      .limit(100)
      .lean();
    filter.$or = [
      { number: pattern },
      { reference: pattern },
      { narration: pattern },
      ...(parties.length > 0
        ? [{ partyId: { $in: parties.map((party) => party._id) } }]
        : []),
    ];
  }

  const direction: SortOrder = query.order === "asc" ? 1 : -1;
  const sort: Record<string, SortOrder> = {
    [SORT_FIELD[query.sortBy]]: direction,
    _id: direction,
  };

  const [vouchers, total] = await Promise.all([
    VoucherModel.find(filter)
      .select(LIST_FIELDS)
      .sort(sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    VoucherModel.countDocuments(filter),
  ]);

  const partyIds = vouchers.flatMap((voucher) =>
    voucher.partyId ? [voucher.partyId] : [],
  );
  const userIds = vouchers.map((voucher) => voucher.createdBy);
  const [parties, users] = await Promise.all([
    PartyModel.find({ _id: { $in: partyIds } })
      .select("code name")
      .lean(),
    UserModel.find({ _id: { $in: userIds } })
      .select("name")
      .lean(),
  ]);
  const id = (value: Types.ObjectId) => value.toString();
  const partyById = new Map(
    parties.map((party) => [
      id(party._id),
      { id: id(party._id), code: party.code, name: party.name },
    ]),
  );
  const userById = new Map(
    users.map((user) => [id(user._id), { id: id(user._id), name: user.name }]),
  );

  return {
    vouchers: vouchers.map((voucher) => {
      const paymentStatus = paymentStatusOf(voucher);
      return {
        id: id(voucher._id),
        number: voucher.number ?? null,
        type: voucher.type,
        typeName: VOUCHER_TYPES[voucher.type],
        status: voucher.status,
        date: formatDateOnly(voucher.date),
        party: voucher.partyId
          ? (partyById.get(id(voucher.partyId)) ?? null)
          : null,
        reference: voucher.reference,
        narration: voucher.narration,
        total: formatAmount(voucher.totals.total),
        currency: voucher.currency ?? null,
        baseTotal: formatAmount(
          voucher.baseTotals?.total ?? voucher.totals.total,
        ),
        paymentStatus,
        outstanding: paymentStatus
          ? formatAmount(voucher.totals.total - (voucher.settledAmount ?? 0))
          : null,
        createdBy: userById.get(id(voucher.createdBy)) ?? null,
        createdAt: voucher.createdAt,
        version: voucher.version,
      };
    }),
    pagination: pageInfo(query.page, query.limit, total),
  };
};
