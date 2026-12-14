import type { ClientSession, Types } from "mongoose";
import { VOUCHER_TYPES, type VoucherType } from "../config/voucherTypes.ts";
import { VoucherCounterModel } from "../models/voucherCounter.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { duplicateKeyFields } from "../utils/mongo.ts";
import { findFinancialYearForDate } from "./period.service.ts";

export type NumberingScope = {
  companyId: string;
  branchId: string;
  branchCode: string;
  type: VoucherType;
  financialYearId: Types.ObjectId | string;
  financialYearCode: string;
};

const counterKey = (scope: NumberingScope) => ({
  companyId: scope.companyId,
  branchId: scope.branchId,
  type: scope.type,
  financialYearId: scope.financialYearId,
});

export const formatVoucherNumber = (
  branchCode: string,
  type: VoucherType,
  financialYearCode: string,
  seq: number,
) =>
  `${branchCode}-${type}-${financialYearCode}-${String(seq).padStart(5, "0")}`;

// Creates the counter if it doesn't exist yet. Call it BEFORE the voucher's transaction:
// inside it, two transactions creating the same counter could fail with a duplicate key
// instead of a write conflict that MongoDB retries.
export const ensureCounter = async (scope: NumberingScope) => {
  try {
    await VoucherCounterModel.updateOne(
      counterKey(scope),
      { $setOnInsert: { seq: 0 } },
      { upsert: true },
    );
  } catch (err) {
    if (!duplicateKeyFields(err)) throw err;
  }
};

// Takes the next number. Must run inside the transaction that saves the voucher and its
// ledger rows:
// - Concurrent saves all increment the same counter document, so MongoDB serialises them
//   (the losers get a write conflict and the transaction is retried): no duplicates.
// - If the save fails, the transaction aborts and the increment is rolled back with it:
//   no gaps.
export const takeNextNumber = async (
  scope: NumberingScope,
  session: ClientSession,
) => {
  if (!session.inTransaction()) {
    throw new Error("takeNextNumber must run inside a transaction");
  }
  const counter = await VoucherCounterModel.findOneAndUpdate(
    counterKey(scope),
    { $inc: { seq: 1 } },
    { session, returnDocument: "after" },
  ).lean();
  if (!counter) {
    throw new Error("Voucher counter is missing: call ensureCounter first");
  }
  return {
    seq: counter.seq,
    number: formatVoucherNumber(
      scope.branchCode,
      scope.type,
      scope.financialYearCode,
      counter.seq,
    ),
  };
};

// The number the next saved voucher would get. Reads only: opening a form, previewing
// or abandoning it never uses a number. Another user may save first, so the final
// number can differ.
export const previewNextNumber = async (
  { companyId, branchId, branchCode }: BranchContext,
  type: VoucherType,
  date: Date,
) => {
  const year = await findFinancialYearForDate(companyId, date);
  const counter = await VoucherCounterModel.findOne({
    companyId,
    branchId,
    type,
    financialYearId: year.id,
  })
    .select("seq")
    .lean();

  return {
    type,
    typeName: VOUCHER_TYPES[type],
    financialYear: { id: year.id.toString(), code: year.code },
    nextNumber: formatVoucherNumber(
      branchCode,
      type,
      year.code,
      (counter?.seq ?? 0) + 1,
    ),
    isPreview: true,
  };
};
