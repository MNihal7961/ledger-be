import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Vouchers"];
const security = [{ bearerAuth: [] }];

export const voucherPaths: OpenAPIV3.PathsObject = {
  "/vouchers/next-number": {
    get: {
      tags,
      summary: "Preview the next voucher number",
      description:
        "For the new-voucher form. Reads only: it never uses a number, so opening or abandoning a form leaves no gap. The real number is assigned when the voucher is saved and can differ if someone else saves first. Needs voucher.create.",
      security,
      parameters: [
        {
          name: "X-Branch-Id",
          in: "header",
          required: true,
          schema: { type: "string" },
        },
        {
          name: "type",
          in: "query",
          required: true,
          schema: {
            type: "string",
            enum: ["SI", "PI", "RV", "PV", "JV", "CN", "DN"],
          },
        },
        {
          name: "date",
          in: "query",
          description: "Voucher date; picks the financial year. Default today.",
          schema: { type: "string", format: "date" },
        },
      ],
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                type: { type: "string" },
                typeName: { type: "string" },
                financialYear: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    code: { type: "string" },
                  },
                },
                nextNumber: { type: "string" },
                isPreview: { type: "boolean" },
              },
            },
            {
              type: "SI",
              typeName: "Sales Invoice",
              financialYear: { id: "…", code: "2026" },
              nextNumber: "DXB-SI-2026-00001",
              isPreview: true,
            },
          ),
        },
        400: errorResponse(
          "Codes: VALIDATION_ERROR, BRANCH_REQUIRED, INVALID_BRANCH_ID",
          "VALIDATION_ERROR",
          "Request validation failed",
          { type: "Type must be one of: SI, PI, RV, PV, JV, CN, DN" },
        ),
        401: unauthorized,
        403: errorResponse(
          "Codes: AUTH_PERMISSION_DENIED, BRANCH_ACCESS_DENIED, BRANCH_INACTIVE",
          "AUTH_PERMISSION_DENIED",
          'You do not have the "voucher.create" permission',
        ),
        409: errorResponse(
          "No financial year covers the date",
          "NO_FINANCIAL_YEAR",
          "No financial year covers this date",
          { date: "No financial year covers this date" },
        ),
      },
    },
  },
};
