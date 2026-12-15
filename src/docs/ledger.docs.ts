import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Ledgers"];
const security = [{ bearerAuth: [] }];

const parameters = (
  idName: "accountId" | "partyId",
): OpenAPIV3.ParameterObject[] => [
  {
    name: "X-Branch-Id",
    in: "header",
    required: true,
    schema: { type: "string" },
  },
  { name: idName, in: "path", required: true, schema: { type: "string" } },
  {
    name: "from",
    in: "query",
    description:
      "First date (YYYY-MM-DD). Rows before it make up the opening balance. Default: from the first row.",
    schema: { type: "string", format: "date" },
  },
  {
    name: "to",
    in: "query",
    description: "Last date (YYYY-MM-DD). Default: no end.",
    schema: { type: "string", format: "date" },
  },
  {
    name: "format",
    in: "query",
    description:
      "csv downloads the whole statement (up to 10,000 rows, no paging)",
    schema: { type: "string", enum: ["json", "csv"], default: "json" },
  },
  {
    name: "page",
    in: "query",
    schema: { type: "integer", minimum: 1, default: 1 },
  },
  {
    name: "limit",
    in: "query",
    schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
  },
];

const amount: OpenAPIV3.SchemaObject = { type: "string", example: "566.83" };

const balance: OpenAPIV3.SchemaObject = {
  type: "object",
  properties: {
    amount,
    side: { type: "string", enum: ["Dr", "Cr"], nullable: true },
  },
};

const namedRef: OpenAPIV3.SchemaObject = {
  type: "object",
  nullable: true,
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    name: { type: "string" },
  },
};

const statementProperties: Record<string, OpenAPIV3.SchemaObject> = {
  period: {
    type: "object",
    properties: {
      from: { type: "string", format: "date", nullable: true },
      to: { type: "string", format: "date", nullable: true },
    },
  },
  opening: balance,
  totals: { type: "object", properties: { debit: amount, credit: amount } },
  closing: balance,
  rows: {
    type: "array",
    items: {
      type: "object",
      properties: {
        id: { type: "string" },
        date: { type: "string", format: "date" },
        voucherId: { type: "string" },
        voucherNumber: { type: "string" },
        voucherType: { type: "string" },
        voucherTypeName: { type: "string" },
        account: namedRef,
        party: namedRef,
        narration: { type: "string" },
        debit: amount,
        credit: amount,
        foreign: {
          type: "object",
          nullable: true,
          description:
            "Party rows of foreign-currency vouchers: the amount in the party's currency. Debit and credit above are in the base currency.",
          properties: {
            currency: { type: "string" },
            debit: amount,
            credit: amount,
          },
        },
        isReversal: {
          type: "boolean",
          description: "A row written when the voucher was cancelled",
        },
        balance: {
          ...balance,
          description: "Running balance after this row",
        },
      },
    },
  },
  pagination: {
    type: "object",
    properties: {
      page: { type: "integer" },
      limit: { type: "integer" },
      total: { type: "integer" },
      totalPages: { type: "integer" },
    },
  },
};

const statementRows = (party: boolean) => [
  {
    id: "…",
    date: "2026-12-14",
    voucherId: "…",
    voucherNumber: "DXB-SI-2026-00001",
    voucherType: "SI",
    voucherTypeName: "Sales Invoice",
    account: { id: "…", code: "1100", name: "Customers" },
    party: party ? { id: "…", code: "C001", name: "Al Noor Trading" } : null,
    narration: "",
    debit: "1566.83",
    credit: "0.00",
    foreign: null,
    isReversal: false,
    balance: { amount: "1566.83", side: "Dr" },
  },
  {
    id: "…",
    date: "2026-12-15",
    voucherId: "…",
    voucherNumber: "DXB-RV-2026-00001",
    voucherType: "RV",
    voucherTypeName: "Receipt",
    account: { id: "…", code: "1100", name: "Customers" },
    party: party ? { id: "…", code: "C001", name: "Al Noor Trading" } : null,
    narration: "",
    debit: "0.00",
    credit: "1000.00",
    foreign: null,
    isReversal: false,
    balance: { amount: "566.83", side: "Dr" },
  },
];

const statementExample = (party: boolean) => ({
  period: { from: "2026-01-01", to: "2026-12-31" },
  opening: { amount: "0.00", side: null },
  totals: { debit: "1566.83", credit: "1000.00" },
  closing: { amount: "566.83", side: "Dr" },
  rows: statementRows(party),
  pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
});

const badRequest = errorResponse(
  "Codes: VALIDATION_ERROR, BRANCH_REQUIRED, INVALID_BRANCH_ID",
  "VALIDATION_ERROR",
  "Request validation failed",
  { to: "To date must be on or after the from date" },
);

const forbidden = errorResponse(
  "Codes: AUTH_PERMISSION_DENIED, BRANCH_ACCESS_DENIED, BRANCH_INACTIVE",
  "AUTH_PERMISSION_DENIED",
  'You do not have the "report.view" permission',
);

export const ledgerPaths: OpenAPIV3.PathsObject = {
  "/ledgers/accounts/{accountId}": {
    get: {
      tags,
      summary: "Account ledger",
      description:
        "Ledger rows of one account in the selected branch, oldest first, with the opening balance before `from`, a running balance on every row and the closing balance at `to`. Balances are debit − credit, shown as an amount and a Dr / Cr side. On the Customers and Suppliers accounts each row also names its party. Needs report.view.",
      security,
      parameters: parameters("accountId"),
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                account: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    code: { type: "string" },
                    name: { type: "string" },
                    group: { type: "string" },
                    isActive: { type: "boolean" },
                  },
                },
                ...statementProperties,
              },
            },
            {
              account: {
                id: "…",
                code: "1100",
                name: "Customers",
                group: "asset",
                isActive: true,
              },
              ...statementExample(true),
            },
          ),
        },
        400: badRequest,
        401: unauthorized,
        403: forbidden,
        404: errorResponse(
          "Not an account of this company",
          "ACCOUNT_NOT_FOUND",
          "Account not found",
        ),
      },
    },
  },
  "/ledgers/parties/{partyId}": {
    get: {
      tags,
      summary: "Customer / supplier ledger",
      description:
        "Every ledger row of one customer or supplier in the selected branch: invoices, notes, receipts, payments and journal rows. Same balances as the account ledger. For a customer a Dr balance is owed to us; for a supplier a Cr balance is what we owe. Balances are in the base currency; for a foreign-currency party each row also carries the foreign amount and `foreignClosing` gives the balance in the party's currency. Needs report.view.",
      security,
      parameters: parameters("partyId"),
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                party: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    type: { type: "string", enum: ["customer", "supplier"] },
                    code: { type: "string" },
                    name: { type: "string" },
                    currency: { type: "string" },
                    creditLimit: { ...amount, nullable: true },
                    isActive: { type: "boolean" },
                  },
                },
                baseCurrency: { type: "string" },
                ...statementProperties,
                foreignClosing: {
                  type: "object",
                  nullable: true,
                  description:
                    "Foreign-currency parties only: closing balance in the party's currency",
                  properties: {
                    currency: { type: "string" },
                    amount,
                    side: {
                      type: "string",
                      enum: ["Dr", "Cr"],
                      nullable: true,
                    },
                  },
                },
              },
            },
            {
              party: {
                id: "…",
                type: "customer",
                code: "C001",
                name: "Al Noor Trading",
                currency: "AED",
                creditLimit: "50000.00",
                isActive: true,
              },
              baseCurrency: "AED",
              ...statementExample(true),
              foreignClosing: null,
            },
          ),
        },
        400: badRequest,
        401: unauthorized,
        403: forbidden,
        404: errorResponse(
          "Not a party of this company",
          "PARTY_NOT_FOUND",
          "Party not found",
        ),
      },
    },
  },
};
