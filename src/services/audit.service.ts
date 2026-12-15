import type { ClientSession, Types } from "mongoose";
import { AccountModel } from "../models/account.model.ts";
import { type AuditAction, AuditLogModel } from "../models/auditLog.model.ts";
import { BranchModel } from "../models/branch.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { UserModel } from "../models/user.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { toCsv } from "../utils/csv.ts";
import { formatDateOnly } from "../utils/date.ts";
import { logger } from "../utils/logger.ts";
import { formatAmount, formatRate, RATE_SCALE } from "../utils/money.ts";
import { escapeRegex, pageInfo } from "../utils/mongo.ts";
import type {
  AuditFilters,
  ListAuditLogsQuery,
} from "../validators/audit.validator.ts";

export type AuditActor = {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
};

export type ClientInfo = {
  ipAddress: string | null;
  userAgent: string | null;
};

type Id = Types.ObjectId;

export type VoucherSnapshotSource = {
  number?: string | null;
  type: string;
  status: string;
  date: Date;
  partyId?: Id | null;
  cashBankAccountId?: Id | null;
  reference: string;
  narration: string;
  lines: {
    itemCode: string;
    itemName: string;
    description: string;
    qty: number;
    rate: number;
    discountPercent: number;
    taxCode: string;
    total: number;
  }[];
  entries: {
    accountId: Id;
    partyId?: Id | null;
    description: string;
    debit: number;
    credit: number;
  }[];
  allocations?: { invoiceNumber: string; amount: number }[] | null;
  totals: { net: number; vat: number; roundOff: number; total: number };
  currency?: string | null;
  exchangeRate?: number | null;
  baseTotals?: { total: number } | null;
  cancelReason?: string | null;
};

type Snapshot = Record<string, unknown>;

const label = (doc?: { code: string; name: string } | null) =>
  doc ? `${doc.code} ${doc.name}` : null;

const snapshotVoucher = async (
  voucher: VoucherSnapshotSource,
): Promise<Snapshot> => {
  const partyIds = [
    voucher.partyId,
    ...voucher.entries.map((entry) => entry.partyId),
  ].filter((id): id is Id => id != null);
  const accountIds = [
    voucher.cashBankAccountId,
    ...voucher.entries.map((entry) => entry.accountId),
  ].filter((id): id is Id => id != null);

  const [parties, accounts] = await Promise.all([
    partyIds.length
      ? PartyModel.find({ _id: { $in: partyIds } })
          .select("code name")
          .lean()
      : [],
    accountIds.length
      ? AccountModel.find({ _id: { $in: accountIds } })
          .select("code name")
          .lean()
      : [],
  ]);
  const partyName = new Map(
    parties.map((party) => [party._id.toString(), label(party)]),
  );
  const accountName = new Map(
    accounts.map((account) => [account._id.toString(), label(account)]),
  );
  const name = (map: Map<string, string | null>, id?: Id | null) =>
    id ? (map.get(id.toString()) ?? id.toString()) : null;

  return {
    number: voucher.number ?? null,
    type: voucher.type,
    status: voucher.status,
    date: formatDateOnly(voucher.date),
    party: name(partyName, voucher.partyId),
    cashBankAccount: name(accountName, voucher.cashBankAccountId),
    reference: voucher.reference,
    narration: voucher.narration,
    lines: voucher.lines.map((line) => ({
      item: `${line.itemCode} ${line.itemName}`,
      description: line.description,
      qty: line.qty,
      rate: formatAmount(line.rate),
      discountPercent: line.discountPercent,
      tax: line.taxCode,
      total: formatAmount(line.total),
    })),
    entries: voucher.entries.map((entry) => ({
      account: name(accountName, entry.accountId),
      party: name(partyName, entry.partyId),
      description: entry.description,
      debit: formatAmount(entry.debit),
      credit: formatAmount(entry.credit),
    })),
    allocations: (voucher.allocations ?? []).map((allocation) => ({
      invoice: allocation.invoiceNumber,
      amount: formatAmount(allocation.amount),
    })),
    totals: {
      net: formatAmount(voucher.totals.net),
      vat: formatAmount(voucher.totals.vat),
      roundOff: formatAmount(voucher.totals.roundOff),
      total: formatAmount(voucher.totals.total),
    },
    currency: voucher.currency ?? null,
    exchangeRate: formatRate(voucher.exchangeRate ?? RATE_SCALE),
    baseTotal: formatAmount(voucher.baseTotals?.total ?? voucher.totals.total),
    cancelReason: voucher.cancelReason || null,
  };
};

const flatten = (value: unknown, path: string, out: Map<string, unknown>) => {
  if (Array.isArray(value)) {
    value.forEach((item, i) =>
      flatten(item, path ? `${path}.${i}` : `${i}`, out),
    );
  } else if (value !== null && typeof value === "object") {
    for (const [field, item] of Object.entries(value)) {
      flatten(item, path ? `${path}.${field}` : field, out);
    }
  } else {
    out.set(path, value ?? null);
  }
};

export const diffSnapshots = (
  before: Snapshot | null,
  after: Snapshot | null,
) => {
  if (!before || !after) return [];
  const from = new Map<string, unknown>();
  const to = new Map<string, unknown>();
  flatten(before, "", from);
  flatten(after, "", to);
  const paths = [...new Set([...from.keys(), ...to.keys()])];
  return paths
    .filter((path) => (from.get(path) ?? null) !== (to.get(path) ?? null))
    .map((path) => ({
      path,
      from: from.get(path) ?? null,
      to: to.get(path) ?? null,
    }));
};

export const recordVoucherAudit = async (
  {
    action,
    actor,
    ctx,
    voucherId,
    before,
    after,
    note = "",
  }: {
    action: AuditAction;
    actor: AuditActor;
    ctx: BranchContext;
    voucherId: Id;
    before: VoucherSnapshotSource | null;
    after: VoucherSnapshotSource | null;
    note?: string;
  },
  session?: ClientSession,
) => {
  const [beforeSnapshot, afterSnapshot] = await Promise.all([
    before ? snapshotVoucher(before) : null,
    after ? snapshotVoucher(after) : null,
  ]);
  const current = after ?? before;
  const entityLabel = current?.number ?? `Draft ${current?.type ?? ""}`.trim();

  await AuditLogModel.create(
    [
      {
        action,
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        userId: actor.userId,
        entityType: "voucher",
        entityId: voucherId,
        entityLabel,
        before: beforeSnapshot,
        after: afterSnapshot,
        changes: diffSnapshots(beforeSnapshot, afterSnapshot),
        note,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
    ],
    session ? { session } : {},
  );
};

export const recordAuthEvent = async ({
  action,
  userId,
  email,
  note = "",
  client,
}: {
  action: Extract<AuditAction, `auth.${string}`>;
  userId: Id | string | null;
  email: string;
  note?: string;
  client: ClientInfo;
}) => {
  try {
    await AuditLogModel.create({
      action,
      userId,
      email: email.slice(0, 254),
      entityType: "user",
      entityId: userId,
      entityLabel: email.slice(0, 254),
      note,
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
    });
  } catch (error) {
    logger.error("Could not write the audit log", { action, error });
  }
};

type AuditRow = {
  _id: Id;
  action: string;
  companyId?: Id | null;
  branchId?: Id | null;
  userId?: Id | null;
  email: string;
  entityType: string;
  entityId?: Id | null;
  entityLabel: string;
  before?: unknown;
  after?: unknown;
  changes: { path: string; from?: unknown; to?: unknown }[];
  note: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
};

const describeRows = async (rows: AuditRow[], withSnapshots: boolean) => {
  const userIds = rows.flatMap((row) => (row.userId ? [row.userId] : []));
  const branchIds = rows.flatMap((row) => (row.branchId ? [row.branchId] : []));
  const [users, branches] = await Promise.all([
    UserModel.find({ _id: { $in: userIds } })
      .select("name email")
      .lean(),
    BranchModel.find({ _id: { $in: branchIds } })
      .select("code name")
      .lean(),
  ]);
  const userById = new Map(
    users.map((user) => [
      user._id.toString(),
      { id: user._id.toString(), name: user.name, email: user.email },
    ]),
  );
  const branchById = new Map(
    branches.map((branch) => [
      branch._id.toString(),
      { id: branch._id.toString(), code: branch.code, name: branch.name },
    ]),
  );

  return rows.map((row) => ({
    id: row._id.toString(),
    at: row.createdAt,
    action: row.action,
    user: row.userId ? (userById.get(row.userId.toString()) ?? null) : null,
    email: row.email || null,
    branch: row.branchId
      ? (branchById.get(row.branchId.toString()) ?? null)
      : null,
    entity: {
      type: row.entityType,
      id: row.entityId ? row.entityId.toString() : null,
      label: row.entityLabel,
    },
    note: row.note,
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    changes: row.changes.map((change) => ({
      path: change.path,
      from: change.from ?? null,
      to: change.to ?? null,
    })),
    ...(withSnapshots
      ? { before: row.before ?? null, after: row.after ?? null }
      : {}),
  }));
};

export const getVoucherHistory = async (
  ctx: BranchContext,
  voucherId: string,
) => {
  const voucher = await VoucherModel.findOne({
    _id: voucherId,
    branchId: ctx.branchId,
  })
    .select("number type status")
    .lean();
  if (!voucher) {
    throw new ApiError(404, "VOUCHER_NOT_FOUND", "Voucher not found");
  }
  const rows = await AuditLogModel.find({
    entityType: "voucher",
    entityId: voucher._id,
  })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  return {
    voucher: {
      id: voucher._id.toString(),
      number: voucher.number ?? null,
      type: voucher.type,
      status: voucher.status,
    },
    history: await describeRows(rows as AuditRow[], true),
  };
};

const DAY_MS = 24 * 60 * 60 * 1000;

const buildFilter = (query: AuditFilters) => {
  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = { $in: query.action };
  if (query.entityType) filter.entityType = query.entityType;
  if (query.entityId) filter.entityId = query.entityId;
  if (query.userId) filter.userId = query.userId;
  if (query.companyId) filter.companyId = query.companyId;
  if (query.branchId) filter.branchId = query.branchId;
  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {
      ...(query.dateFrom ? { $gte: query.dateFrom } : {}),
      ...(query.dateTo
        ? { $lt: new Date(query.dateTo.getTime() + DAY_MS) }
        : {}),
    };
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [
      { entityLabel: pattern },
      { email: pattern },
      { note: pattern },
    ];
  }
  return filter;
};

export const listAuditLogs = async (query: ListAuditLogsQuery) => {
  const filter = buildFilter(query);
  const [rows, total] = await Promise.all([
    AuditLogModel.find(filter)
      .select("-before -after")
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    AuditLogModel.countDocuments(filter),
  ]);
  return {
    logs: await describeRows(rows as AuditRow[], false),
    pagination: pageInfo(query.page, query.limit, total),
  };
};

export const EXPORT_LIMIT = 10_000;

export const exportAuditLogsCsv = async (query: AuditFilters) => {
  const rows = await AuditLogModel.find(buildFilter(query))
    .select("-before -after")
    .sort({ createdAt: -1, _id: -1 })
    .limit(EXPORT_LIMIT)
    .lean();
  const logs = await describeRows(rows as AuditRow[], false);

  return toCsv(
    [
      "Time (UTC)",
      "Action",
      "User",
      "Email",
      "Branch",
      "Entity",
      "Note",
      "IP address",
      "Changes",
    ],
    logs.map((log) => [
      log.at.toISOString(),
      log.action,
      log.user?.name ?? "",
      log.user?.email ?? log.email ?? "",
      log.branch?.code ?? "",
      log.entity.label,
      log.note,
      log.ipAddress ?? "",
      log.changes
        .map(
          (change) =>
            `${change.path}: ${change.from ?? "—"} → ${change.to ?? "—"}`,
        )
        .join("; "),
    ]),
  );
};
