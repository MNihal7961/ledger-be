import mongoose, { type ClientSession, Types } from "mongoose";
import { VOUCHER_TYPES, type VoucherType } from "../config/voucherTypes.ts";
import { AccountModel } from "../models/account.model.ts";
import { CompanyModel } from "../models/company.model.ts";
import { FinancialYearModel } from "../models/financialYear.model.ts";
import { LedgerEntryModel } from "../models/ledgerEntry.model.ts";
import { PartyModel } from "../models/party.model.ts";
import { UserModel } from "../models/user.model.ts";
import { VoucherModel } from "../models/voucher.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatDateOnly } from "../utils/date.ts";
import { formatAmount, formatRate, RATE_SCALE } from "../utils/money.ts";
import type {
  PaymentStatus,
  VoucherInput,
} from "../validators/voucher.validator.ts";
import {
  replaceLedgerRows,
  reverseLedgerRows,
  writeLedgerRows,
} from "./ledger.service.ts";
import {
  ensureCounter,
  previewNextNumber,
  type NumberingScope,
  takeNextNumber,
} from "./numbering.service.ts";
import {
  assertDateOpen,
  checkDate,
  findFinancialYearForDate,
} from "./period.service.ts";
import {
  type AuditActor,
  recordVoucherAudit,
  type VoucherSnapshotSource,
} from "./audit.service.ts";
import { assertPermission } from "./permission.service.ts";
import type { Totals } from "./posting.service.ts";
import {
  type AllocationDoc,
  type BuiltVoucher,
  buildVoucher,
  type EntryDoc,
  invalid,
  key,
  type LineDoc,
  storedToInput,
  voucherFields,
} from "./voucherBuild.service.ts";

const voucherNotFound = () =>
  new ApiError(404, "VOUCHER_NOT_FOUND", "Voucher not found");

const notDraft = (message = "Only a draft voucher can be posted") =>
  new ApiError(409, "VOUCHER_NOT_DRAFT", message);

const versionConflict = () =>
  new ApiError(
    409,
    "VOUCHER_VERSION_CONFLICT",
    "This voucher was changed by someone else. Reload it and try again.",
    { version: "Out of date" },
  );

const linkedPayments = (message: string, field = "status") =>
  new ApiError(409, "VOUCHER_HAS_LINKED_PAYMENTS", message, {
    [field]: message,
  });

export const paymentStatusOf = (voucher: {
  type: string;
  status: string;
  totals: { total: number };
  settledAmount?: number | null;
}): PaymentStatus | null => {
  if (voucher.status !== "posted") return null;
  if (voucher.type !== "SI" && voucher.type !== "PI") return null;
  const settled = voucher.settledAmount ?? 0;
  if (settled === 0) return "unpaid";
  return settled < voucher.totals.total ? "partly_paid" : "paid";
};

const loadVoucher = async (
  ctx: BranchContext,
  voucherId: string | Types.ObjectId,
) => {
  const voucher = await VoucherModel.findOne({
    _id: voucherId,
    branchId: ctx.branchId,
  }).lean();
  if (!voucher) throw voucherNotFound();
  return voucher;
};

const makerCheckerOn = async (companyId: string) => {
  const company = await CompanyModel.findById(companyId)
    .select("makerChecker")
    .lean();
  return company?.makerChecker ?? false;
};

const approvalRequired = () => {
  const message =
    "This company requires approval: save the voucher as a draft and another user posts it";
  return new ApiError(409, "MAKER_CHECKER_DRAFT_REQUIRED", message, {
    post: message,
  });
};

const assertNotOwnDraft = (
  draft: { createdBy: Types.ObjectId; updatedBy?: Types.ObjectId | null },
  userId: string,
) => {
  const own =
    key(draft.createdBy) === key(userId) ||
    (draft.updatedBy != null && key(draft.updatedBy) === key(userId));
  if (own) {
    throw new ApiError(
      403,
      "SELF_APPROVAL_NOT_ALLOWED",
      "You created or last edited this draft, so another user must post it",
    );
  }
};

const creditLimitStatus = async (
  companyId: string,
  built: BuiltVoucher,
  session?: ClientSession,
  excludeVoucherId?: Types.ObjectId,
) => {
  const limit = built.party?.creditLimit;
  if (built.type !== "SI" || limit == null || !built.party) return null;
  if (!built.partyAccountId) return null;

  const [result] = await LedgerEntryModel.aggregate<{ balance: number }>([
    {
      $match: {
        companyId: new Types.ObjectId(companyId),
        partyId: built.party.id,
        accountId: built.partyAccountId,
        ...(excludeVoucherId ? { voucherId: { $ne: excludeVoucherId } } : {}),
      },
    },
    {
      $group: {
        _id: null,
        balance: { $sum: { $subtract: ["$debit", "$credit"] } },
      },
    },
  ]).session(session ?? null);

  const balance = result?.balance ?? 0;
  const afterVoucher = balance + built.baseTotals.total;
  return { limit, balance, afterVoucher, exceeded: afterVoucher > limit };
};

const assertCreditLimit = async (
  companyId: string,
  built: BuiltVoucher,
  session: ClientSession,
  excludeVoucherId?: Types.ObjectId,
) => {
  const status = await creditLimitStatus(
    companyId,
    built,
    session,
    excludeVoucherId,
  );
  if (status?.exceeded) {
    const message = `This invoice takes ${built.party?.name ?? "the customer"} to ${formatAmount(status.afterVoucher)}, over the credit limit of ${formatAmount(status.limit)}`;
    throw new ApiError(409, "CREDIT_LIMIT_EXCEEDED", message, {
      partyId: message,
    });
  }
};

const applyAllocations = async (
  allocations: AllocationDoc[],
  session: ClientSession,
) => {
  for (const [i, allocation] of allocations.entries()) {
    const result = await VoucherModel.updateOne(
      {
        _id: allocation.invoiceId,
        status: "posted",
        $expr: {
          $lte: [
            { $add: ["$settledAmount", allocation.amount] },
            "$totals.total",
          ],
        },
      },
      { $inc: { settledAmount: allocation.amount } },
      { session },
    );
    if (result.matchedCount > 0) continue;

    const invoice = await VoucherModel.findById(allocation.invoiceId)
      .select("status totals settledAmount")
      .session(session)
      .lean();
    if (!invoice || invoice.status !== "posted") {
      const message = `${allocation.invoiceNumber} is no longer posted`;
      throw new ApiError(409, "INVOICE_NOT_POSTED", message, {
        [`allocations.${i}.invoiceId`]: message,
      });
    }
    const message = `Only ${formatAmount(invoice.totals.total - (invoice.settledAmount ?? 0))} is outstanding on ${allocation.invoiceNumber}`;
    throw new ApiError(409, "ALLOCATION_EXCEEDS_OUTSTANDING", message, {
      [`allocations.${i}.amount`]: message,
    });
  }
};

const releaseAllocations = async (
  allocations: AllocationDoc[],
  session: ClientSession,
) => {
  for (const allocation of allocations) {
    await VoucherModel.updateOne(
      { _id: allocation.invoiceId },
      { $inc: { settledAmount: -allocation.amount } },
      { session },
    );
  }
};

const explainDraftMiss = async (
  draftId: Types.ObjectId,
  session: ClientSession,
) => {
  const current = await VoucherModel.findById(draftId)
    .select("status")
    .session(session)
    .lean();
  return current?.status === "draft"
    ? versionConflict()
    : notDraft("This voucher is no longer a draft");
};

type PostingOptions = {
  draft?: {
    id: Types.ObjectId;
    version?: number | undefined;
    notBy?: Types.ObjectId | undefined;
  };
  before?: VoucherSnapshotSource | null;
  note?: string;
};

const afterSnapshot = (
  built: BuiltVoucher,
  extra: { number?: string | null; status: string; cancelReason?: string },
): VoucherSnapshotSource => ({
  ...voucherFields(built),
  type: built.type,
  ...extra,
});

const commitPosting = async (
  ctx: BranchContext,
  actor: AuditActor,
  built: BuiltVoucher,
  { draft, before = null, note = "" }: PostingOptions = {},
) => {
  const year = await findFinancialYearForDate(ctx.companyId, built.date);
  const scope: NumberingScope = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    branchCode: ctx.branchCode,
    type: built.type,
    financialYearId: year.id,
    financialYearCode: year.code,
  };
  await ensureCounter(scope);

  const userId = new Types.ObjectId(actor.userId);
  const voucherId = draft?.id ?? new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    await assertDateOpen(ctx.companyId, built.date, session);
    await assertCreditLimit(ctx.companyId, built, session);
    const { number } = await takeNextNumber(scope, session);

    const posted = {
      ...voucherFields(built),
      number,
      status: "posted" as const,
      financialYearId: year.id,
      postedBy: userId,
      postedAt: new Date(),
      updatedBy: userId,
    };
    if (draft) {
      const result = await VoucherModel.updateOne(
        {
          _id: draft.id,
          branchId: ctx.branchId,
          status: "draft",
          ...(draft.version === undefined ? {} : { version: draft.version }),
          ...(draft.notBy
            ? {
                createdBy: { $ne: draft.notBy },
                updatedBy: { $ne: draft.notBy },
              }
            : {}),
        },
        { $set: posted, $inc: { version: 1 } },
        { session },
      );
      if (result.matchedCount === 0) {
        throw await explainDraftMiss(draft.id, session);
      }
    } else {
      await VoucherModel.create(
        [
          {
            _id: voucherId,
            companyId: ctx.companyId,
            branchId: ctx.branchId,
            type: built.type,
            createdBy: userId,
            ...posted,
          },
        ],
        { session },
      );
    }

    await applyAllocations(built.allocations, session);
    await writeLedgerRows(
      {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        financialYearId: year.id,
        voucherId,
        voucherNumber: number,
        voucherType: built.type,
        date: built.date,
        narration: built.narration,
      },
      built.rows,
      session,
    );
    await recordVoucherAudit(
      {
        action: "voucher.post",
        actor,
        ctx,
        voucherId,
        before,
        after: afterSnapshot(built, { number, status: "posted" }),
        note,
      },
      session,
    );
  });
  return voucherId;
};

type NamedRef = { id: string; code: string; name: string };

const compact = <T>(values: (T | null | undefined)[]) =>
  values.filter((value): value is T => value != null);

const loadNames = async (
  accountIds: Types.ObjectId[],
  partyIds: Types.ObjectId[],
  userIds: Types.ObjectId[],
) => {
  const [accounts, parties, users] = await Promise.all([
    AccountModel.find({ _id: { $in: accountIds } })
      .select("code name")
      .lean(),
    PartyModel.find({ _id: { $in: partyIds } })
      .select("code name")
      .lean(),
    UserModel.find({ _id: { $in: userIds } })
      .select("name")
      .lean(),
  ]);
  const named = (doc: {
    _id: Types.ObjectId;
    code: string;
    name: string;
  }): NamedRef => ({ id: doc._id.toString(), code: doc.code, name: doc.name });
  return {
    account: new Map(
      accounts.map((account) => [key(account._id), named(account)]),
    ),
    party: new Map(parties.map((party) => [key(party._id), named(party)])),
    user: new Map(
      users.map((user) => [
        key(user._id),
        { id: user._id.toString(), name: user.name },
      ]),
    ),
  };
};

type LedgerRowView = {
  accountId: Types.ObjectId;
  partyId: Types.ObjectId | null;
  debit: number;
  credit: number;
  currency?: string | null;
  foreignDebit?: number;
  foreignCredit?: number;
  isReversal: boolean;
};

type PaymentLink = {
  id: Types.ObjectId;
  number: string;
  date: Date;
  amount: number;
};

type VoucherView = {
  id: string | null;
  type: VoucherType;
  number: string | null;
  status: string;
  date: Date;
  financialYearCode: string | null;
  partyId: Types.ObjectId | null;
  cashBankAccountId: Types.ObjectId | null;
  reference: string;
  narration: string;
  lines: LineDoc[];
  entries: EntryDoc[];
  allocations: AllocationDoc[];
  totals: Totals;
  currency: string | null;
  exchangeRate: number;
  baseTotals: Totals | null;
  exchangeDifference: number;
  settledAmount: number;
  payments: PaymentLink[];
  version: number;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  postedBy: Types.ObjectId | null;
  postedAt: Date | null;
  cancelledBy: Types.ObjectId | null;
  cancelledAt: Date | null;
  cancelReason: string;
  createdAt: Date | null;
  updatedAt: Date | null;
};

const formatTotals = (totals: Totals) => ({
  amount: formatAmount(totals.amount),
  discount: formatAmount(totals.discount),
  net: formatAmount(totals.net),
  vat: formatAmount(totals.vat),
  roundOff: formatAmount(totals.roundOff),
  total: formatAmount(totals.total),
});

const describeVoucher = async (voucher: VoucherView, rows: LedgerRowView[]) => {
  const names = await loadNames(
    compact([
      voucher.cashBankAccountId,
      ...voucher.entries.map((entry) => entry.accountId),
      ...rows.map((row) => row.accountId),
    ]),
    compact([
      voucher.partyId,
      ...voucher.entries.map((entry) => entry.partyId),
      ...rows.map((row) => row.partyId),
    ]),
    compact([
      voucher.createdBy,
      voucher.updatedBy,
      voucher.postedBy,
      voucher.cancelledBy,
    ]),
  );
  const ref = <T>(map: Map<string, T>, id: Types.ObjectId | null) =>
    id ? (map.get(key(id)) ?? null) : null;
  const paymentStatus = paymentStatusOf(voucher);

  return {
    id: voucher.id,
    number: voucher.number,
    type: voucher.type,
    typeName: VOUCHER_TYPES[voucher.type],
    status: voucher.status,
    date: formatDateOnly(voucher.date),
    financialYear: voucher.financialYearCode,
    party: ref(names.party, voucher.partyId),
    cashBankAccount: ref(names.account, voucher.cashBankAccountId),
    reference: voucher.reference,
    narration: voucher.narration,
    lines: voucher.lines.map((line) => ({
      itemId: line.itemId.toString(),
      itemCode: line.itemCode,
      itemName: line.itemName,
      description: line.description,
      qty: line.qty,
      rate: formatAmount(line.rate),
      discountPercent: line.discountPercent,
      taxId: line.taxId.toString(),
      taxCode: line.taxCode,
      taxRate: line.taxRate,
      amount: formatAmount(line.amount),
      discount: formatAmount(line.discount),
      net: formatAmount(line.net),
      vat: formatAmount(line.vat),
      total: formatAmount(line.total),
      baseNet: formatAmount(line.baseNet ?? line.net),
      baseVat: formatAmount(line.baseVat ?? line.vat),
    })),
    entries: voucher.entries.map((entry) => ({
      account: ref(names.account, entry.accountId),
      party: ref(names.party, entry.partyId),
      description: entry.description,
      debit: formatAmount(entry.debit),
      credit: formatAmount(entry.credit),
    })),
    allocations: voucher.allocations.map((allocation) => ({
      invoiceId: allocation.invoiceId.toString(),
      invoiceNumber: allocation.invoiceNumber,
      amount: formatAmount(allocation.amount),
      exchangeRate: formatRate(allocation.exchangeRate ?? RATE_SCALE),
    })),
    totals: formatTotals(voucher.totals),
    currency: voucher.currency,
    exchangeRate: formatRate(voucher.exchangeRate),
    baseTotals: formatTotals(voucher.baseTotals ?? voucher.totals),
    exchangeDifference: formatAmount(voucher.exchangeDifference),
    settlement: paymentStatus && {
      paymentStatus,
      settled: formatAmount(voucher.settledAmount),
      outstanding: formatAmount(voucher.totals.total - voucher.settledAmount),
      payments: voucher.payments.map((payment) => ({
        id: payment.id.toString(),
        number: payment.number,
        date: formatDateOnly(payment.date),
        amount: formatAmount(payment.amount),
      })),
    },
    ledger: {
      rows: rows.map((row) => ({
        account: ref(names.account, row.accountId),
        party: ref(names.party, row.partyId),
        debit: formatAmount(row.debit),
        credit: formatAmount(row.credit),
        foreign: row.currency
          ? {
              currency: row.currency,
              debit: formatAmount(row.foreignDebit ?? 0),
              credit: formatAmount(row.foreignCredit ?? 0),
            }
          : null,
        isReversal: row.isReversal,
      })),
      totalDebit: formatAmount(rows.reduce((sum, row) => sum + row.debit, 0)),
      totalCredit: formatAmount(rows.reduce((sum, row) => sum + row.credit, 0)),
    },
    cancellation:
      voucher.status === "cancelled"
        ? {
            reason: voucher.cancelReason,
            by: ref(names.user, voucher.cancelledBy),
            at: voucher.cancelledAt,
          }
        : null,
    version: voucher.version,
    createdBy: ref(names.user, voucher.createdBy),
    updatedBy: ref(names.user, voucher.updatedBy),
    postedBy: ref(names.user, voucher.postedBy),
    postedAt: voucher.postedAt,
    createdAt: voucher.createdAt,
    updatedAt: voucher.updatedAt,
  };
};

const loadPayments = async (invoiceId: Types.ObjectId) => {
  const payments = await VoucherModel.find({
    "allocations.invoiceId": invoiceId,
    status: "posted",
  })
    .select("number date allocations")
    .sort({ date: 1, _id: 1 })
    .lean();
  return payments.map((payment) => ({
    id: payment._id,
    number: payment.number ?? "",
    date: payment.date,
    amount: payment.allocations
      .filter((allocation) => key(allocation.invoiceId) === key(invoiceId))
      .reduce((sum, a) => sum + a.amount, 0),
  }));
};

export const getVoucher = async (
  ctx: BranchContext,
  voucherId: string | Types.ObjectId,
) => {
  const voucher = await loadVoucher(ctx, voucherId);
  const isInvoice = voucher.type === "SI" || voucher.type === "PI";

  const [rows, year, payments] = await Promise.all([
    LedgerEntryModel.find({ voucherId: voucher._id })
      .select(
        "accountId partyId debit credit currency foreignDebit foreignCredit isReversal",
      )
      .sort({ _id: 1 })
      .lean(),
    voucher.financialYearId
      ? FinancialYearModel.findById(voucher.financialYearId)
          .select("code")
          .lean()
      : null,
    isInvoice && (voucher.settledAmount ?? 0) > 0
      ? loadPayments(voucher._id)
      : [],
  ]);

  return describeVoucher(
    {
      id: voucher._id.toString(),
      type: voucher.type,
      number: voucher.number ?? null,
      status: voucher.status,
      date: voucher.date,
      financialYearCode: year?.code ?? null,
      partyId: voucher.partyId ?? null,
      cashBankAccountId: voucher.cashBankAccountId ?? null,
      reference: voucher.reference,
      narration: voucher.narration,
      lines: voucher.lines,
      entries: voucher.entries.map((entry) => ({
        ...entry,
        partyId: entry.partyId ?? null,
      })),
      allocations: voucher.allocations ?? [],
      totals: voucher.totals,
      currency: voucher.currency ?? null,
      exchangeRate: voucher.exchangeRate ?? RATE_SCALE,
      baseTotals: voucher.baseTotals ?? null,
      exchangeDifference: voucher.exchangeDifference ?? 0,
      settledAmount: voucher.settledAmount ?? 0,
      payments,
      version: voucher.version,
      createdBy: voucher.createdBy,
      updatedBy: voucher.updatedBy,
      postedBy: voucher.postedBy ?? null,
      postedAt: voucher.postedAt ?? null,
      cancelledBy: voucher.cancelledBy ?? null,
      cancelledAt: voucher.cancelledAt ?? null,
      cancelReason: voucher.cancelReason ?? "",
      createdAt: voucher.createdAt,
      updatedAt: voucher.updatedAt,
    },
    rows.map((row) => ({
      ...row,
      partyId: row.partyId ?? null,
      isReversal: row.isReversal ?? false,
    })),
  );
};

export const previewVoucher = async (
  ctx: BranchContext,
  input: VoucherInput,
) => {
  const built = await buildVoucher(ctx, input);
  const period = await checkDate(ctx.companyId, built.date);
  const creditLimit = await creditLimitStatus(ctx.companyId, built);
  const numberPreview = period.financialYear
    ? (await previewNextNumber(ctx, built.type, built.date)).nextNumber
    : null;

  return {
    voucher: await describeVoucher(
      {
        id: null,
        type: built.type,
        number: null,
        status: "preview",
        date: built.date,
        financialYearCode: period.financialYear?.code ?? null,
        partyId: built.party?.id ?? null,
        cashBankAccountId: built.cashBankAccountId,
        reference: built.reference,
        narration: built.narration,
        lines: built.lines,
        entries: built.entries,
        allocations: built.allocations,
        totals: built.totals,
        currency: built.currency,
        exchangeRate: built.exchangeRate,
        baseTotals: built.baseTotals,
        exchangeDifference: built.exchangeDifference,
        settledAmount: 0,
        payments: [],
        version: 1,
        createdBy: null,
        updatedBy: null,
        postedBy: null,
        postedAt: null,
        cancelledBy: null,
        cancelledAt: null,
        cancelReason: "",
        createdAt: null,
        updatedAt: null,
      },
      built.rows.map((row) => ({ ...row, isReversal: false })),
    ),
    numberPreview,
    period: {
      postingAllowed: period.postingAllowed,
      reason: period.reason,
      message: period.message,
    },
    creditLimit: creditLimit && {
      limit: formatAmount(creditLimit.limit),
      balance: formatAmount(creditLimit.balance),
      afterVoucher: formatAmount(creditLimit.afterVoucher),
      exceeded: creditLimit.exceeded,
    },
  };
};

export const createVoucher = async (
  ctx: BranchContext,
  actor: AuditActor,
  input: VoucherInput,
  note = "",
) => {
  if (input.post && (await makerCheckerOn(ctx.companyId))) {
    throw approvalRequired();
  }
  const built = await buildVoucher(ctx, input);
  if (input.post) {
    const voucherId = await commitPosting(ctx, actor, built, {
      note: note || "Created and posted",
    });
    return getVoucher(ctx, voucherId);
  }

  const voucherId = new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    await VoucherModel.create(
      [
        {
          _id: voucherId,
          companyId: ctx.companyId,
          branchId: ctx.branchId,
          type: built.type,
          status: "draft",
          ...voucherFields(built),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        },
      ],
      { session },
    );
    await recordVoucherAudit(
      {
        action: "voucher.create",
        actor,
        ctx,
        voucherId,
        before: null,
        after: afterSnapshot(built, { status: "draft" }),
        note,
      },
      session,
    );
  });
  return getVoucher(ctx, voucherId);
};

export const postVoucher = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucherId: string,
  version?: number,
) => {
  const draft = await loadVoucher(ctx, voucherId);
  if (draft.status !== "draft") throw notDraft();
  if (version !== undefined && draft.version !== version) {
    throw versionConflict();
  }
  const makerChecker = await makerCheckerOn(ctx.companyId);
  if (makerChecker) assertNotOwnDraft(draft, actor.userId);

  const built = await buildVoucher(ctx, storedToInput(draft));
  await commitPosting(ctx, actor, built, {
    draft: {
      id: draft._id,
      version,
      notBy: makerChecker ? new Types.ObjectId(actor.userId) : undefined,
    },
    before: draft,
  });
  return getVoucher(ctx, draft._id);
};

type LoadedVoucher = Awaited<ReturnType<typeof loadVoucher>>;

const updateDraft = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucher: LoadedVoucher,
  input: VoucherInput & { version: number },
) => {
  await assertPermission(actor.userId, ctx.branchId, "voucher.create");
  if (input.post) {
    await assertPermission(actor.userId, ctx.branchId, "voucher.post");
    if (await makerCheckerOn(ctx.companyId)) throw approvalRequired();
  }

  const built = await buildVoucher(ctx, input);
  if (input.post) {
    await commitPosting(ctx, actor, built, {
      draft: { id: voucher._id, version: input.version },
      before: voucher,
      note: "Edited and posted",
    });
    return;
  }

  await mongoose.connection.transaction(async (session) => {
    const result = await VoucherModel.updateOne(
      {
        _id: voucher._id,
        branchId: ctx.branchId,
        status: "draft",
        version: input.version,
      },
      {
        $set: {
          ...voucherFields(built),
          updatedBy: new Types.ObjectId(actor.userId),
        },
        $inc: { version: 1 },
      },
      { session },
    );
    if (result.matchedCount === 0) {
      throw await explainDraftMiss(voucher._id, session);
    }
    await recordVoucherAudit(
      {
        action: "voucher.update",
        actor,
        ctx,
        voucherId: voucher._id,
        before: voucher,
        after: afterSnapshot(built, { status: "draft" }),
      },
      session,
    );
  });
};

const updatePosted = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucher: LoadedVoucher,
  input: VoucherInput & { version: number },
) => {
  await assertPermission(actor.userId, ctx.branchId, "voucher.edit");

  const built = await buildVoucher(ctx, input);
  const year = await findFinancialYearForDate(ctx.companyId, built.date);
  if (
    !voucher.financialYearId ||
    key(year.id) !== key(voucher.financialYearId)
  ) {
    const message =
      "A posted voucher can't move to another financial year: its number belongs to its year. Cancel it and create a new one.";
    throw new ApiError(409, "FINANCIAL_YEAR_CHANGE", message, {
      date: message,
    });
  }

  await mongoose.connection.transaction(async (session) => {
    await assertDateOpen(ctx.companyId, voucher.date, session);
    if (built.date.getTime() !== voucher.date.getTime()) {
      await assertDateOpen(ctx.companyId, built.date, session);
    }

    const current = await VoucherModel.findOne({
      _id: voucher._id,
      branchId: ctx.branchId,
    })
      .select(
        "status version settledAmount partyId allocations number exchangeRate",
      )
      .session(session)
      .lean();
    if (!current || current.status !== "posted" || !current.number) {
      throw new ApiError(
        409,
        "VOUCHER_NOT_POSTED",
        "This voucher is no longer posted",
      );
    }
    if (current.version !== input.version) throw versionConflict();

    const settled = current.settledAmount ?? 0;
    if (settled > 0) {
      if (built.totals.total < settled) {
        throw linkedPayments(
          `Payments of ${formatAmount(settled)} are linked to this invoice, so its total can't go below that`,
          "lines",
        );
      }
      if (key(current.partyId ?? "") !== key(built.party?.id ?? "")) {
        throw linkedPayments(
          "Payments are linked to this invoice. Unlink them before changing the party.",
          "partyId",
        );
      }
      if ((current.exchangeRate ?? RATE_SCALE) !== built.exchangeRate) {
        throw linkedPayments(
          "Payments are linked to this invoice. Unlink them before changing the exchange rate.",
          "exchangeRate",
        );
      }
    }

    await assertCreditLimit(ctx.companyId, built, session, voucher._id);
    await releaseAllocations(current.allocations ?? [], session);
    await applyAllocations(built.allocations, session);

    await VoucherModel.updateOne(
      { _id: voucher._id, status: "posted", version: input.version },
      {
        $set: {
          ...voucherFields(built),
          updatedBy: new Types.ObjectId(actor.userId),
        },
        $inc: { version: 1 },
      },
      { session },
    );
    await replaceLedgerRows(
      {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        financialYearId: year.id,
        voucherId: voucher._id,
        voucherNumber: current.number,
        voucherType: voucher.type,
        date: built.date,
        narration: built.narration,
      },
      built.rows,
      session,
    );
    await recordVoucherAudit(
      {
        action: "voucher.update",
        actor,
        ctx,
        voucherId: voucher._id,
        before: voucher,
        after: afterSnapshot(built, {
          number: current.number,
          status: "posted",
        }),
      },
      session,
    );
  });
};

export const updateVoucher = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucherId: string,
  input: VoucherInput,
) => {
  const { version } = input;
  if (version === undefined) {
    throw invalid({ version: "Send the version of the voucher you loaded" });
  }
  const voucher = await loadVoucher(ctx, voucherId);
  if (input.type !== voucher.type) {
    throw invalid({ type: "The voucher type can't be changed" });
  }
  if (voucher.status === "cancelled") {
    throw new ApiError(
      409,
      "VOUCHER_CANCELLED",
      "A cancelled voucher can't be edited",
    );
  }
  if (voucher.version !== version) throw versionConflict();

  if (voucher.status === "draft") {
    await updateDraft(ctx, actor, voucher, { ...input, version });
  } else {
    await updatePosted(ctx, actor, voucher, { ...input, version });
  }
  return getVoucher(ctx, voucher._id);
};

export const cancelVoucher = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucherId: string,
  { reason, version }: { reason: string; version?: number | undefined },
) => {
  const voucher = await loadVoucher(ctx, voucherId);
  if (voucher.status === "draft") {
    throw new ApiError(
      409,
      "VOUCHER_NOT_POSTED",
      "A draft can't be cancelled. Delete it instead.",
    );
  }
  if (voucher.status === "cancelled") {
    throw new ApiError(
      409,
      "VOUCHER_ALREADY_CANCELLED",
      "This voucher is already cancelled",
    );
  }
  if (version !== undefined && voucher.version !== version) {
    throw versionConflict();
  }

  await mongoose.connection.transaction(async (session) => {
    await assertDateOpen(ctx.companyId, voucher.date, session);

    const current = await VoucherModel.findById(voucher._id)
      .select("status version settledAmount allocations")
      .session(session)
      .lean();
    if (!current || current.status !== "posted") {
      throw new ApiError(
        409,
        "VOUCHER_ALREADY_CANCELLED",
        "This voucher is already cancelled",
      );
    }
    if (current.version !== voucher.version) throw versionConflict();

    if ((current.settledAmount ?? 0) > 0) {
      const payments = await VoucherModel.find({
        "allocations.invoiceId": voucher._id,
        status: "posted",
      })
        .select("number")
        .session(session)
        .lean();
      const numbers = payments.map((payment) => payment.number).join(", ");
      throw linkedPayments(
        `Linked to ${numbers}. Remove the invoice from them or cancel them first.`,
      );
    }

    const userId = new Types.ObjectId(actor.userId);
    await releaseAllocations(current.allocations ?? [], session);
    await reverseLedgerRows(voucher._id, `Cancelled: ${reason}`, session);
    await VoucherModel.updateOne(
      { _id: voucher._id, status: "posted", version: current.version },
      {
        $set: {
          status: "cancelled",
          cancelReason: reason,
          cancelledBy: userId,
          cancelledAt: new Date(),
          updatedBy: userId,
        },
        $inc: { version: 1 },
      },
      { session },
    );
    await recordVoucherAudit(
      {
        action: "voucher.cancel",
        actor,
        ctx,
        voucherId: voucher._id,
        before: voucher,
        after: { ...voucher, status: "cancelled", cancelReason: reason },
        note: reason,
      },
      session,
    );
  });
  return getVoucher(ctx, voucher._id);
};

export const deleteVoucher = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucherId: string,
) => {
  const voucher = await loadVoucher(ctx, voucherId);
  const message =
    "Only drafts can be deleted. Cancel a posted voucher instead.";
  if (voucher.status !== "draft") throw notDraft(message);

  await mongoose.connection.transaction(async (session) => {
    const result = await VoucherModel.deleteOne(
      { _id: voucher._id, branchId: ctx.branchId, status: "draft" },
      { session },
    );
    if (result.deletedCount === 0) throw notDraft(message);
    await recordVoucherAudit(
      {
        action: "voucher.delete",
        actor,
        ctx,
        voucherId: voucher._id,
        before: voucher,
        after: null,
      },
      session,
    );
  });
};

export const copyVoucher = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucherId: string,
  date: Date,
) => {
  const voucher = await loadVoucher(ctx, voucherId);
  return createVoucher(
    ctx,
    actor,
    storedToInput(voucher, { date, keepAllocations: false }),
    `Copied from ${voucher.number ?? `a draft ${voucher.type}`}`,
  );
};

export const bulkPostVouchers = async (
  ctx: BranchContext,
  actor: AuditActor,
  voucherIds: string[],
) => {
  const results = [];
  for (const voucherId of voucherIds) {
    try {
      const voucher = await postVoucher(ctx, actor, voucherId);
      results.push({
        voucherId,
        ok: true,
        number: voucher.number,
        error: null,
      });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      results.push({
        voucherId,
        ok: false,
        number: null,
        error: {
          code: error.code,
          message: error.message,
          fields: error.fields,
        },
      });
    }
  }
  return {
    posted: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    results,
  };
};
