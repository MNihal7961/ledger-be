import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Vouchers"];
const security = [{ bearerAuth: [] }];

const branchHeader: OpenAPIV3.ParameterObject = {
  name: "X-Branch-Id",
  in: "header",
  required: true,
  schema: { type: "string" },
};

const voucherIdParam: OpenAPIV3.ParameterObject = {
  name: "voucherId",
  in: "path",
  required: true,
  schema: { type: "string" },
};

const amount: OpenAPIV3.SchemaObject = {
  type: "string",
  example: "1566.83",
  description: "2-decimal string",
};

const amountInput: OpenAPIV3.SchemaObject = {
  oneOf: [{ type: "string" }, { type: "number" }],
  description: "Up to 2 decimals",
};

const ref = (name: string): OpenAPIV3.ReferenceObject => ({
  $ref: `#/components/schemas/${name}`,
});

const namedRef: OpenAPIV3.SchemaObject = {
  type: "object",
  nullable: true,
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    name: { type: "string" },
  },
};

const common: Record<string, OpenAPIV3.SchemaObject> = {
  date: { type: "string", format: "date", example: "2026-12-14" },
  reference: { type: "string", maxLength: 50 },
  narration: { type: "string", maxLength: 500 },
  post: {
    type: "boolean",
    default: false,
    description:
      "false saves a draft (no number, no ledger rows). true posts at once and also needs voucher.post.",
  },
};

const itemVoucherInput: OpenAPIV3.SchemaObject = {
  type: "object",
  required: ["type", "date", "partyId", "lines"],
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: ["SI", "PI", "CN", "DN"] },
    ...common,
    partyId: {
      type: "string",
      description: "Customer for SI / CN, supplier for PI / DN",
    },
    lines: {
      type: "array",
      minItems: 1,
      maxItems: 200,
      items: {
        type: "object",
        required: ["itemId", "qty"],
        additionalProperties: false,
        properties: {
          itemId: { type: "string" },
          description: { type: "string", maxLength: 200 },
          qty: {
            oneOf: [{ type: "string" }, { type: "number" }],
            description: "Above 0, up to 3 decimals",
          },
          rate: { ...amountInput, description: "Default: the item's price" },
          discountPercent: {
            oneOf: [{ type: "string" }, { type: "number" }],
            description: "0–100, up to 2 decimals. Default 0",
          },
          taxId: { type: "string", description: "Default: the item's tax" },
        },
      },
    },
    roundOff: {
      oneOf: [{ type: "string" }, { type: "number" }],
      description:
        "Adjustment to the payable total, -0.99 to 0.99. Posted to Round Off. Default 0",
    },
  },
};

const paymentVoucherInput: OpenAPIV3.SchemaObject = {
  type: "object",
  required: ["type", "date", "partyId", "cashBankAccountId", "amount"],
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: ["RV", "PV"] },
    ...common,
    partyId: {
      type: "string",
      description: "Customer for RV, supplier for PV",
    },
    cashBankAccountId: {
      type: "string",
      description: "An active cash or bank account",
    },
    amount: { ...amountInput, description: "More than 0" },
  },
};

const journalVoucherInput: OpenAPIV3.SchemaObject = {
  type: "object",
  required: ["type", "date", "entries"],
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: ["JV"] },
    ...common,
    entries: {
      type: "array",
      minItems: 2,
      maxItems: 200,
      description: "Total debit must equal total credit",
      items: {
        type: "object",
        required: ["accountId"],
        additionalProperties: false,
        properties: {
          accountId: { type: "string" },
          partyId: {
            type: "string",
            nullable: true,
            description:
              "Required on the Customers / Suppliers accounts (a party of that kind), not allowed on others",
          },
          description: { type: "string", maxLength: 200 },
          debit: { ...amountInput, description: "Enter a debit or a credit" },
          credit: amountInput,
        },
      },
    },
  },
};

export const voucherSchemas: Record<string, OpenAPIV3.SchemaObject> = {
  VoucherInput: {
    oneOf: [itemVoucherInput, paymentVoucherInput, journalVoucherInput],
    discriminator: { propertyName: "type" },
  },
  Voucher: {
    type: "object",
    properties: {
      id: { type: "string", nullable: true },
      number: { type: "string", nullable: true, example: "DXB-SI-2026-00001" },
      type: {
        type: "string",
        enum: ["SI", "PI", "RV", "PV", "JV", "CN", "DN"],
      },
      typeName: { type: "string" },
      status: {
        type: "string",
        enum: ["draft", "posted", "cancelled", "preview"],
      },
      date: { type: "string", format: "date" },
      financialYear: { type: "string", nullable: true },
      party: namedRef,
      cashBankAccount: namedRef,
      reference: { type: "string" },
      narration: { type: "string" },
      lines: {
        type: "array",
        items: {
          type: "object",
          properties: {
            itemId: { type: "string" },
            itemCode: { type: "string" },
            itemName: { type: "string" },
            description: { type: "string" },
            qty: { type: "number" },
            rate: amount,
            discountPercent: { type: "number" },
            taxId: { type: "string" },
            taxCode: { type: "string" },
            taxRate: { type: "number" },
            amount,
            discount: amount,
            net: amount,
            vat: amount,
            total: amount,
          },
        },
      },
      entries: {
        type: "array",
        items: {
          type: "object",
          properties: {
            account: namedRef,
            party: namedRef,
            description: { type: "string" },
            debit: amount,
            credit: amount,
          },
        },
      },
      totals: {
        type: "object",
        properties: {
          amount,
          discount: amount,
          net: amount,
          vat: amount,
          roundOff: amount,
          total: amount,
        },
      },
      ledger: {
        type: "object",
        description:
          "The ledger rows. For drafts and previews: the rows that posting would write.",
        properties: {
          rows: {
            type: "array",
            items: {
              type: "object",
              properties: {
                account: namedRef,
                party: namedRef,
                debit: amount,
                credit: amount,
              },
            },
          },
          totalDebit: amount,
          totalCredit: amount,
        },
      },
      version: { type: "integer" },
      createdBy: {
        type: "object",
        nullable: true,
        properties: { id: { type: "string" }, name: { type: "string" } },
      },
      postedBy: {
        type: "object",
        nullable: true,
        properties: { id: { type: "string" }, name: { type: "string" } },
      },
      postedAt: { type: "string", format: "date-time", nullable: true },
      createdAt: { type: "string", format: "date-time", nullable: true },
      updatedAt: { type: "string", format: "date-time", nullable: true },
    },
  },
};

const workedExample = {
  type: "SI",
  date: "2026-12-14",
  partyId: "<Al Noor Trading id>",
  reference: "PO-1001",
  lines: [
    { itemId: "<Item A id>", qty: "10", rate: "125.50", discountPercent: "5" },
    { itemId: "<Item B id>", qty: "3", rate: "99.99" },
  ],
  post: true,
};

const postedExample = {
  id: "…",
  number: "DXB-SI-2026-00001",
  type: "SI",
  typeName: "Sales Invoice",
  status: "posted",
  date: "2026-12-14",
  financialYear: "2026",
  party: { id: "…", code: "C001", name: "Al Noor Trading" },
  cashBankAccount: null,
  reference: "PO-1001",
  narration: "",
  lines: [
    {
      itemCode: "ITEM-A",
      qty: 10,
      rate: "125.50",
      discountPercent: 5,
      taxCode: "VAT5",
      taxRate: 5,
      amount: "1255.00",
      discount: "62.75",
      net: "1192.25",
      vat: "59.61",
      total: "1251.86",
    },
    {
      itemCode: "ITEM-B",
      qty: 3,
      rate: "99.99",
      discountPercent: 0,
      taxCode: "VAT5",
      taxRate: 5,
      amount: "299.97",
      discount: "0.00",
      net: "299.97",
      vat: "15.00",
      total: "314.97",
    },
  ],
  entries: [],
  totals: {
    amount: "1554.97",
    discount: "62.75",
    net: "1492.22",
    vat: "74.61",
    roundOff: "0.00",
    total: "1566.83",
  },
  ledger: {
    rows: [
      {
        account: { code: "1100", name: "Customers" },
        party: { code: "C001", name: "Al Noor Trading" },
        debit: "1566.83",
        credit: "0.00",
      },
      {
        account: { code: "4000", name: "Sales" },
        party: null,
        debit: "0.00",
        credit: "1492.22",
      },
      {
        account: { code: "2100", name: "VAT Output" },
        party: null,
        debit: "0.00",
        credit: "74.61",
      },
    ],
    totalDebit: "1566.83",
    totalCredit: "1566.83",
  },
  version: 1,
};

const validationError = errorResponse(
  "Codes: VALIDATION_ERROR, VOUCHER_NOT_BALANCED, BRANCH_REQUIRED, INVALID_BRANCH_ID. Field paths look like lines.0.itemId or entries.1.partyId.",
  "VALIDATION_ERROR",
  "Request validation failed",
  { "lines.1.itemId": "Item is inactive" },
);

const forbidden = (permission: string) =>
  errorResponse(
    "Codes: AUTH_PERMISSION_DENIED, BRANCH_ACCESS_DENIED, BRANCH_INACTIVE",
    "AUTH_PERMISSION_DENIED",
    `You do not have the "${permission}" permission`,
  );

const postingConflict = errorResponse(
  "Codes: PERIOD_LOCKED, NO_FINANCIAL_YEAR, FINANCIAL_YEAR_CLOSED, CREDIT_LIMIT_EXCEEDED, COMPANY_SETUP_INCOMPLETE, VOUCHER_NOT_DRAFT",
  "PERIOD_LOCKED",
  "The books are locked up to 2026-11-30",
  { date: "The books are locked up to 2026-11-30" },
);

const notFound = errorResponse(
  "Not in this branch",
  "VOUCHER_NOT_FOUND",
  "Voucher not found",
);

export const voucherPaths: OpenAPIV3.PathsObject = {
  "/vouchers/next-number": {
    get: {
      tags,
      summary: "Preview the next voucher number",
      description:
        "For the new-voucher form. Reads only: it never uses a number, so opening or abandoning a form leaves no gap. The real number is assigned when the voucher is saved and can differ if someone else saves first. Needs voucher.create.",
      security,
      parameters: [
        branchHeader,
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
  "/vouchers/preview": {
    post: {
      tags,
      summary: "Calculate a voucher without saving it",
      description:
        "Runs the same checks and maths as saving and returns the voucher, its ledger rows, the number it would get, whether its date can be posted and the customer's credit limit position. Saves nothing and uses no number. Needs voucher.create.",
      security,
      parameters: [branchHeader],
      requestBody: {
        required: true,
        content: json(ref("VoucherInput"), workedExample),
      },
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                voucher: ref("Voucher"),
                numberPreview: { type: "string", nullable: true },
                period: {
                  type: "object",
                  properties: {
                    postingAllowed: { type: "boolean" },
                    reason: { type: "string", nullable: true },
                    message: { type: "string", nullable: true },
                  },
                },
                creditLimit: {
                  type: "object",
                  nullable: true,
                  description: "Sales invoices to a customer with a limit only",
                  properties: {
                    limit: amount,
                    balance: amount,
                    afterVoucher: amount,
                    exceeded: { type: "boolean" },
                  },
                },
              },
            },
            {
              voucher: {
                ...postedExample,
                id: null,
                number: null,
                status: "preview",
              },
              numberPreview: "DXB-SI-2026-00001",
              period: { postingAllowed: true, reason: null, message: null },
              creditLimit: {
                limit: "50000.00",
                balance: "0.00",
                afterVoucher: "1566.83",
                exceeded: false,
              },
            },
          ),
        },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.create"),
        409: errorResponse(
          "A system account is missing",
          "COMPANY_SETUP_INCOMPLETE",
          "The company has no SALES system account. Run the seed or contact an administrator.",
        ),
      },
    },
  },
  "/vouchers": {
    post: {
      tags,
      summary: "Create a voucher (draft or posted)",
      description:
        "post:false saves a draft: no number, no ledger rows. post:true (also needs voucher.post) checks the period and the customer's credit limit, takes the next number and writes the voucher and its ledger rows in one transaction: if anything fails nothing is saved and the number is not used. Totals, numbers, company and branch are set by the server. Needs voucher.create.",
      security,
      parameters: [branchHeader],
      requestBody: {
        required: true,
        content: json(ref("VoucherInput"), workedExample),
      },
      responses: {
        201: {
          description: "Created",
          content: json(ref("Voucher"), postedExample),
        },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.post"),
        409: postingConflict,
      },
    },
  },
  "/vouchers/{voucherId}/post": {
    post: {
      tags,
      summary: "Post a draft",
      description:
        "Re-checks the draft against the current masters, the period and the credit limit, then numbers it and writes its ledger rows in one transaction. Needs voucher.post.",
      security,
      parameters: [branchHeader, voucherIdParam],
      responses: {
        200: {
          description: "OK",
          content: json(ref("Voucher"), postedExample),
        },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.post"),
        404: notFound,
        409: postingConflict,
      },
    },
  },
  "/vouchers/{voucherId}": {
    get: {
      tags,
      summary: "Get a voucher with its ledger rows",
      description: "Only vouchers of the selected branch. Needs voucher.view.",
      security,
      parameters: [branchHeader, voucherIdParam],
      responses: {
        200: {
          description: "OK",
          content: json(ref("Voucher"), postedExample),
        },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.view"),
        404: notFound,
      },
    },
  },
};
