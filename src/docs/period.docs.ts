import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Financial years & lock date"];
const security = [{ bearerAuth: [] }];
const str = { type: "string" } as const;
const day = { type: "string", format: "date", example: "2026-01-01" } as const;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const branchHeader: OpenAPIV3.ParameterObject = {
  name: "X-Branch-Id",
  in: "header",
  required: true,
  description:
    "Selected branch; financial years and the lock date belong to its company",
  schema: str,
};
const forbidden = errorResponse(
  "Codes: AUTH_PERMISSION_DENIED (needs period.view / period.manage in this branch), BRANCH_ACCESS_DENIED, BRANCH_INACTIVE",
  "AUTH_PERMISSION_DENIED",
  'You do not have the "period.manage" permission',
);
const badRequest = (fields: Record<string, string>) =>
  errorResponse(
    "Codes: VALIDATION_ERROR, BRANCH_REQUIRED, INVALID_BRANCH_ID",
    "VALIDATION_ERROR",
    "Request validation failed",
    fields,
  );
const notFound = errorResponse(
  "Financial year not found",
  "FINANCIAL_YEAR_NOT_FOUND",
  "Financial year not found",
);
const lockDateBody = json(
  {
    type: "object",
    properties: { lockDate: { ...day, nullable: true } },
  },
  { lockDate: "2026-03-31" },
);

export const periodSchemas: Record<string, OpenAPIV3.SchemaObject> = {
  FinancialYear: {
    type: "object",
    properties: {
      id: str,
      code: {
        type: "string",
        example: "2026",
        description: "Used in voucher numbers",
      },
      name: { type: "string", example: "FY 2026" },
      startDate: day,
      endDate: { ...day, example: "2026-12-31" },
      isClosed: { type: "boolean" },
      isCurrent: { type: "boolean", description: "Today falls in this year" },
      createdAt: { type: "string", format: "date-time" },
      updatedAt: { type: "string", format: "date-time" },
    },
  },
};

export const periodPaths: OpenAPIV3.PathsObject = {
  "/financial-years": {
    parameters: [branchHeader],
    get: {
      tags,
      summary: "List financial years (newest first)",
      security,
      responses: {
        200: {
          description: "OK",
          content: json({
            type: "object",
            properties: {
              financialYears: { type: "array", items: ref("FinancialYear") },
            },
          }),
        },
        401: unauthorized,
        403: forbidden,
      },
    },
    post: {
      tags,
      summary: "Create a financial year",
      description:
        "Years of one company can't overlap. At most 18 months long. Dates can't change afterwards.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["code", "startDate", "endDate"],
            properties: {
              code: str,
              name: { type: "string", description: 'Default "FY <code>"' },
              startDate: day,
              endDate: day,
            },
          },
          { code: "2028", startDate: "2028-01-01", endDate: "2028-12-31" },
        ),
      },
      responses: {
        201: { description: "Created", content: json(ref("FinancialYear")) },
        400: badRequest({ endDate: "End date must be after the start date" }),
        401: unauthorized,
        403: forbidden,
        409: errorResponse(
          "Codes: FINANCIAL_YEAR_OVERLAP, FINANCIAL_YEAR_CODE_TAKEN",
          "FINANCIAL_YEAR_OVERLAP",
          "These dates overlap financial year 2026",
          { startDate: "Overlaps another financial year" },
        ),
      },
    },
  },
  "/financial-years/{financialYearId}": {
    parameters: [
      branchHeader,
      { name: "financialYearId", in: "path", required: true, schema: str },
    ],
    get: {
      tags,
      summary: "Get a financial year",
      security,
      responses: {
        200: { description: "OK", content: json(ref("FinancialYear")) },
        401: unauthorized,
        403: forbidden,
        404: notFound,
      },
    },
    patch: {
      tags,
      summary: "Rename, close or reopen a financial year",
      description: "No voucher can be posted or edited in a closed year.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            properties: { name: str, isClosed: { type: "boolean" } },
          },
          { isClosed: true },
        ),
      },
      responses: {
        200: { description: "OK", content: json(ref("FinancialYear")) },
        400: badRequest({ body: "Nothing to update" }),
        401: unauthorized,
        403: forbidden,
        404: notFound,
      },
    },
  },
  "/periods/lock-date": {
    parameters: [branchHeader],
    get: {
      tags,
      summary: "Get the company's lock date",
      security,
      responses: {
        200: { description: "OK", content: lockDateBody },
        401: unauthorized,
        403: forbidden,
      },
    },
    put: {
      tags,
      summary: "Set or clear the lock date",
      description:
        "Vouchers dated on or before the lock date can't be posted, edited or cancelled. `null` removes the lock. Can't be in the future.",
      security,
      requestBody: { required: true, content: lockDateBody },
      responses: {
        200: { description: "OK", content: lockDateBody },
        400: badRequest({ lockDate: "The lock date can't be in the future" }),
        401: unauthorized,
        403: forbidden,
      },
    },
  },
  "/periods/check": {
    parameters: [branchHeader],
    get: {
      tags,
      summary: "Can a voucher dated this day be posted or edited?",
      description:
        "For the voucher form. Needs period.view or voucher.create. `reason`: PERIOD_LOCKED, NO_FINANCIAL_YEAR, FINANCIAL_YEAR_CLOSED or null.",
      security,
      parameters: [{ name: "date", in: "query", required: true, schema: day }],
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                date: day,
                postingAllowed: { type: "boolean" },
                reason: { type: "string", nullable: true },
                message: { type: "string", nullable: true },
                financialYear: { ...ref("FinancialYear"), nullable: true },
              },
            },
            {
              date: "2026-02-10",
              postingAllowed: false,
              reason: "PERIOD_LOCKED",
              message: "The books are locked up to 2026-03-31",
              financialYear: { code: "2026", name: "FY 2026", "…": "…" },
            },
          ),
        },
        400: badRequest({ date: "Enter a valid date as YYYY-MM-DD" }),
        401: unauthorized,
        403: forbidden,
      },
    },
  },
};
