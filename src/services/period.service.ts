import mongoose, { type ClientSession, type Types } from "mongoose";
import { CompanyModel } from "../models/company.model.ts";
import {
  type FinancialYear,
  FinancialYearModel,
} from "../models/financialYear.model.ts";
import { ApiError } from "../utils/ApiError.ts";
import { formatDateOnly, todayUtc } from "../utils/date.ts";
import { toConflict } from "../utils/mongo.ts";
import type {
  CreateFinancialYearInput,
  UpdateFinancialYearInput,
} from "../validators/period.validator.ts";

const FY_FIELDS = "code name startDate endDate isClosed createdAt updatedAt";

const toFinancialYearView = (
  year: FinancialYear & { _id: Types.ObjectId },
  today = todayUtc(),
) => ({
  id: year._id.toString(),
  code: year.code,
  name: year.name,
  startDate: formatDateOnly(year.startDate),
  endDate: formatDateOnly(year.endDate),
  isClosed: year.isClosed,
  isCurrent: year.startDate <= today && today <= year.endDate,
  createdAt: year.createdAt,
  updatedAt: year.updatedAt,
});

const yearNotFound = () =>
  new ApiError(404, "FINANCIAL_YEAR_NOT_FOUND", "Financial year not found");

export const listFinancialYears = async (companyId: string) => {
  const years = await FinancialYearModel.find({ companyId })
    .select(FY_FIELDS)
    .sort({ startDate: -1 })
    .lean();
  const today = todayUtc();
  return years.map((year) => toFinancialYearView(year, today));
};

export const getFinancialYear = async (companyId: string, yearId: string) => {
  const year = await FinancialYearModel.findOne({ _id: yearId, companyId })
    .select(FY_FIELDS)
    .lean();
  if (!year) throw yearNotFound();
  return toFinancialYearView(year);
};

export const createFinancialYear = async (
  companyId: string,
  { code, name, startDate, endDate }: CreateFinancialYearInput,
) => {
  try {
    let yearId: Types.ObjectId | undefined;
    await mongoose.connection.transaction(async (session) => {
      // Touching the company row makes concurrent creates conflict and retry
      await CompanyModel.updateOne(
        { _id: companyId },
        { $currentDate: { updatedAt: true } },
        { session, timestamps: false },
      );
      const overlapping = await FinancialYearModel.findOne({
        companyId,
        startDate: { $lte: endDate },
        endDate: { $gte: startDate },
      })
        .select("code")
        .session(session)
        .lean();
      if (overlapping) {
        throw new ApiError(
          409,
          "FINANCIAL_YEAR_OVERLAP",
          `These dates overlap financial year ${overlapping.code}`,
          { startDate: "Overlaps another financial year" },
        );
      }
      const [year] = await FinancialYearModel.create(
        [{ companyId, code, name: name || `FY ${code}`, startDate, endDate }],
        { session },
      );
      yearId = year?._id;
    });
    return getFinancialYear(companyId, String(yearId));
  } catch (error) {
    throw toConflict(error, {
      code: {
        code: "FINANCIAL_YEAR_CODE_TAKEN",
        message: "Financial year code is already in use",
      },
    });
  }
};

export const updateFinancialYear = async (
  companyId: string,
  yearId: string,
  input: UpdateFinancialYearInput,
) => {
  const result = await FinancialYearModel.updateOne(
    { _id: yearId, companyId },
    { $set: input },
    { runValidators: true },
  );
  if (result.matchedCount === 0) throw yearNotFound();
  return getFinancialYear(companyId, yearId);
};

export const getLockDate = async (companyId: string) => {
  const company = await CompanyModel.findById(companyId)
    .select("lockDate")
    .lean();
  return {
    lockDate: company?.lockDate ? formatDateOnly(company.lockDate) : null,
  };
};

export const setLockDate = async (companyId: string, lockDate: Date | null) => {
  if (lockDate && lockDate > todayUtc()) {
    throw new ApiError(400, "VALIDATION_ERROR", "Request validation failed", {
      lockDate: "The lock date can't be in the future",
    });
  }
  await CompanyModel.updateOne({ _id: companyId }, { $set: { lockDate } });
  return getLockDate(companyId);
};

type PeriodProblem = { code: string; message: string };

const findPeriodProblem = async (
  companyId: string,
  date: Date,
  session?: ClientSession,
) => {
  // Sequential: a transaction's session can't run operations in parallel
  const company = await CompanyModel.findById(companyId)
    .select("lockDate")
    .session(session ?? null)
    .lean();
  const year = await FinancialYearModel.findOne({
    companyId,
    startDate: { $lte: date },
    endDate: { $gte: date },
  })
    .select(FY_FIELDS)
    .session(session ?? null)
    .lean();

  let problem: PeriodProblem | null = null;
  if (company?.lockDate && date <= company.lockDate) {
    problem = {
      code: "PERIOD_LOCKED",
      message: `The books are locked up to ${formatDateOnly(company.lockDate)}`,
    };
  } else if (!year) {
    problem = {
      code: "NO_FINANCIAL_YEAR",
      message: "No financial year covers this date",
    };
  } else if (year.isClosed) {
    problem = {
      code: "FINANCIAL_YEAR_CLOSED",
      message: `Financial year ${year.code} is closed`,
    };
  }
  return { problem, year };
};

export const checkDate = async (companyId: string, date: Date) => {
  const { problem, year } = await findPeriodProblem(companyId, date);
  return {
    date: formatDateOnly(date),
    postingAllowed: problem === null,
    reason: problem?.code ?? null,
    message: problem?.message ?? null,
    financialYear: year ? toFinancialYearView(year) : null,
  };
};

export const assertDateOpen = async (
  companyId: string,
  date: Date,
  session?: ClientSession,
) => {
  const { problem, year } = await findPeriodProblem(companyId, date, session);
  if (problem || !year) {
    const { code, message } = problem ?? {
      code: "NO_FINANCIAL_YEAR",
      message: "No financial year covers this date",
    };
    throw new ApiError(409, code, message, { date: message });
  }
  return { id: year._id, code: year.code };
};

export const findFinancialYearForDate = async (
  companyId: string,
  date: Date,
) => {
  const year = await FinancialYearModel.findOne({
    companyId,
    startDate: { $lte: date },
    endDate: { $gte: date },
  })
    .select("code")
    .lean();
  if (!year) {
    const message = "No financial year covers this date";
    throw new ApiError(409, "NO_FINANCIAL_YEAR", message, { date: message });
  }
  return { id: year._id, code: year.code };
};
