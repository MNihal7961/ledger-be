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
  version: {
    type: "integer",
    description:
      "Required on PUT: the version you loaded. A different version means someone else changed the voucher (409 VOUCHER_VERSION_CONFLICT).",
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
    exchangeRate: {
      oneOf: [{ type: "string" }, { type: "number" }],
      example: "3.6725",
      description:
        "Base-currency units for 1 unit of the party's currency, up to 6 decimals. Required when the party's currency is not the company's base currency; leave it out (or send 1) otherwise. Amounts in the body are in the party's currency.",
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
          rate: {
            ...amountInput,
            description:
              "Default: the item's price, converted at the exchange rate for a foreign-currency party",
          },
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
    exchangeRate: {
      oneOf: [{ type: "string" }, { type: "number" }],
      example: "3.6725",
      description:
        "Base-currency units for 1 unit of the party's currency, up to 6 decimals. Required when the party's currency is not the company's base currency; leave it out (or send 1) otherwise. Amounts in the body are in the party's currency.",
    },
    cashBankAccountId: {
      type: "string",
      description: "An active cash or bank account",
    },
    amount: { ...amountInput, description: "More than 0" },
    allocations: {
      type: "array",
      maxItems: 100,
      description:
        "Links to posted invoices of the same party in this branch (SI for RV, PI for PV). Their sum can't exceed the amount; each can't exceed what is still outstanding on the invoice.",
      items: {
        type: "object",
        required: ["invoiceId", "amount"],
        additionalProperties: false,
        properties: {
          invoiceId: { type: "string" },
          amount: amountInput,
        },
      },
    },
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
            baseNet: { ...amount, description: "Net in the base currency" },
            baseVat: { ...amount, description: "VAT in the base currency" },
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
      currency: {
        type: "string",
        nullable: true,
        example: "USD",
        description:
          "The party's currency; the amounts above are in it. Null on vouchers saved before multi-currency (base currency).",
      },
      exchangeRate: {
        type: "string",
        example: "1",
        description: "Base-currency units for 1 unit of `currency`",
      },
      baseTotals: {
        type: "object",
        description: "The totals in the base currency, as posted to the ledger",
        properties: {
          amount,
          discount: amount,
          net: amount,
          vat: amount,
          roundOff: amount,
          total: amount,
        },
      },
      exchangeDifference: {
        ...amount,
        description:
          "Receipts and payments: gain (positive) or loss (negative) posted to Exchange Gain/Loss because the invoices were booked at a different rate",
      },
      allocations: {
        type: "array",
        description: "Receipts and payments: the invoices they settle",
        items: {
          type: "object",
          properties: {
            invoiceId: { type: "string" },
            invoiceNumber: { type: "string" },
            amount,
            exchangeRate: {
              type: "string",
              description: "The invoice's rate, used to clear it",
            },
          },
        },
      },
      settlement: {
        type: "object",
        nullable: true,
        description: "Posted SI / PI only",
        properties: {
          paymentStatus: {
            type: "string",
            enum: ["unpaid", "partly_paid", "paid"],
          },
          settled: amount,
          outstanding: amount,
          payments: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                number: { type: "string" },
                date: { type: "string", format: "date" },
                amount,
              },
            },
          },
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
                foreign: {
                  type: "object",
                  nullable: true,
                  description: "Party rows of foreign-currency vouchers",
                  properties: {
                    currency: { type: "string" },
                    debit: amount,
                    credit: amount,
                  },
                },
                isReversal: {
                  type: "boolean",
                  description: "Written when the voucher was cancelled",
                },
              },
            },
          },
          totalDebit: amount,
          totalCredit: amount,
        },
      },
      cancellation: {
        type: "object",
        nullable: true,
        properties: {
          reason: { type: "string" },
          by: {
            type: "object",
            nullable: true,
            properties: { id: { type: "string" }, name: { type: "string" } },
          },
          at: { type: "string", format: "date-time" },
        },
      },
      version: {
        type: "integer",
        description: "Goes up by 1 on every change; send it back on PUT",
      },
      updatedBy: {
        type: "object",
        nullable: true,
        properties: { id: { type: "string" }, name: { type: "string" } },
      },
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
  "Codes: PERIOD_LOCKED, NO_FINANCIAL_YEAR, FINANCIAL_YEAR_CLOSED, CREDIT_LIMIT_EXCEEDED, COMPANY_SETUP_INCOMPLETE, VOUCHER_NOT_DRAFT, VOUCHER_VERSION_CONFLICT, INVOICE_NOT_POSTED, ALLOCATION_EXCEEDS_OUTSTANDING, MAKER_CHECKER_DRAFT_REQUIRED",
  "PERIOD_LOCKED",
  "The books are locked up to 2026-11-30",
  { date: "The books are locked up to 2026-11-30" },
);

const query = (
  name: string,
  schema: OpenAPIV3.SchemaObject,
  description?: string,
): OpenAPIV3.ParameterObject => ({
  name,
  in: "query",
  schema,
  ...(description ? { description } : {}),
});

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
    get: {
      tags,
      summary: "List vouchers",
      description:
        "All vouchers of the selected branch with filters, search and server-side pagination. Newest first by default. Needs voucher.view.",
      security,
      parameters: [
        branchHeader,
        query("page", { type: "integer", minimum: 1, default: 1 }),
        query("limit", {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 20,
        }),
        query(
          "type",
          { type: "string", example: "SI,RV" },
          "One or more of SI, PI, RV, PV, JV, CN, DN, comma-separated",
        ),
        query(
          "status",
          { type: "string", example: "posted" },
          "One or more of draft, posted, cancelled, comma-separated",
        ),
        query(
          "paymentStatus",
          { type: "string", enum: ["unpaid", "partly_paid", "paid"] },
          "Posted SI / PI only, e.g. the open invoices of a party for a receipt",
        ),
        query("partyId", { type: "string" }),
        query("createdBy", { type: "string" }, "User id"),
        query(
          "awaitingApproval",
          { type: "boolean" },
          "Drafts that someone else created and last edited, i.e. the ones you may post under maker-checker",
        ),
        query("dateFrom", { type: "string", format: "date" }),
        query("dateTo", { type: "string", format: "date" }),
        query("amountMin", { type: "string" }, "Voucher total, e.g. 1000"),
        query("amountMax", { type: "string" }),
        query(
          "search",
          { type: "string" },
          "Matches the number, reference, narration or the party's name / code",
        ),
        query("sortBy", {
          type: "string",
          enum: ["date", "number", "total", "createdAt"],
          default: "date",
        }),
        query("order", {
          type: "string",
          enum: ["asc", "desc"],
          default: "desc",
        }),
      ],
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                vouchers: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      number: { type: "string", nullable: true },
                      type: { type: "string" },
                      typeName: { type: "string" },
                      status: { type: "string" },
                      date: { type: "string", format: "date" },
                      party: namedRef,
                      reference: { type: "string" },
                      narration: { type: "string" },
                      total: amount,
                      currency: { type: "string", nullable: true },
                      baseTotal: amount,
                      paymentStatus: { type: "string", nullable: true },
                      outstanding: { ...amount, nullable: true },
                      createdBy: {
                        type: "object",
                        nullable: true,
                        properties: {
                          id: { type: "string" },
                          name: { type: "string" },
                        },
                      },
                      createdAt: { type: "string", format: "date-time" },
                      version: { type: "integer" },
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
              },
            },
            {
              vouchers: [
                {
                  id: "…",
                  number: "DXB-SI-2026-00001",
                  type: "SI",
                  typeName: "Sales Invoice",
                  status: "posted",
                  date: "2026-12-14",
                  party: { id: "…", code: "C001", name: "Al Noor Trading" },
                  reference: "PO-1001",
                  narration: "",
                  total: "1566.83",
                  currency: "AED",
                  baseTotal: "1566.83",
                  paymentStatus: "partly_paid",
                  outstanding: "566.83",
                  createdBy: { id: "…", name: "Demo Accountant" },
                  createdAt: "2026-12-14T09:30:00.000Z",
                  version: 1,
                },
              ],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
            },
          ),
        },
        400: errorResponse(
          "Codes: VALIDATION_ERROR, BRANCH_REQUIRED, INVALID_BRANCH_ID",
          "VALIDATION_ERROR",
          "Request validation failed",
          { dateTo: "To date must be on or after the from date" },
        ),
        401: unauthorized,
        403: forbidden("voucher.view"),
      },
    },
    post: {
      tags,
      summary: "Create a voucher (draft or posted)",
      description:
        "post:false saves a draft: no number, no ledger rows. post:true (also needs voucher.post) checks the period and the customer's credit limit, takes the next number and writes the voucher and its ledger rows in one transaction: if anything fails nothing is saved and the number is not used. Totals, numbers, company and branch are set by the server. When the company has maker-checker on, post:true is refused with MAKER_CHECKER_DRAFT_REQUIRED: save a draft and another user posts it. Needs voucher.create.",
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
        "Re-checks the draft against the current masters, the period and the credit limit, then numbers it and writes its ledger rows in one transaction. When the company has maker-checker on, the user who created or last edited the draft can't post it (SELF_APPROVAL_NOT_ALLOWED). Needs voucher.post.",
      security,
      parameters: [branchHeader, voucherIdParam],
      requestBody: {
        required: false,
        content: json(
          {
            type: "object",
            additionalProperties: false,
            properties: { version: { type: "integer" } },
          },
          { version: 1 },
        ),
      },
      responses: {
        200: {
          description: "OK",
          content: json(ref("Voucher"), postedExample),
        },
        400: validationError,
        401: unauthorized,
        403: errorResponse(
          "Codes: FORBIDDEN, SELF_APPROVAL_NOT_ALLOWED",
          "SELF_APPROVAL_NOT_ALLOWED",
          "You created or last edited this draft, so another user must post it",
        ),
        404: notFound,
        409: postingConflict,
      },
    },
  },
  "/vouchers/{voucherId}/pdf": {
    get: {
      tags,
      summary: "Print a voucher as PDF",
      description:
        "An A4 PDF with the company and branch header, the party, the lines / entries / invoices, the totals (and base-currency total for foreign vouchers), narration and signature lines. Drafts and cancelled vouchers carry a DRAFT / CANCELLED stamp. Shown inline; add `download=true` to download it. Needs voucher.view.",
      security,
      parameters: [
        branchHeader,
        voucherIdParam,
        query(
          "download",
          { type: "boolean" },
          "Send as an attachment instead of inline",
        ),
      ],
      responses: {
        200: {
          description: "The PDF",
          content: {
            "application/pdf": {
              schema: { type: "string", format: "binary" },
            },
          },
        },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.view"),
        404: notFound,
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
    put: {
      tags,
      summary: "Edit a voucher",
      description:
        "Same body as create, plus the `version` you loaded; the type can't change. A **draft** needs voucher.create (and voucher.post with post:true). A **posted** voucher needs voucher.edit: in one transaction its old ledger rows are replaced, its number is kept and its version goes up by 1. Both the old and the new date must be after the lock date and in the same financial year. An invoice with linked payments can't drop below the amount paid, change party or change exchange rate. Under maker-checker, post:true on a draft is refused (MAKER_CHECKER_DRAFT_REQUIRED). Cancelled vouchers can't be edited.",
      security,
      parameters: [branchHeader, voucherIdParam],
      requestBody: {
        required: true,
        content: json(ref("VoucherInput"), { ...workedExample, version: 1 }),
      },
      responses: {
        200: {
          description: "OK",
          content: json(ref("Voucher"), { ...postedExample, version: 2 }),
        },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.edit"),
        404: notFound,
        409: errorResponse(
          "Codes: VOUCHER_VERSION_CONFLICT, VOUCHER_CANCELLED, VOUCHER_NOT_POSTED, FINANCIAL_YEAR_CHANGE, VOUCHER_HAS_LINKED_PAYMENTS, PERIOD_LOCKED, FINANCIAL_YEAR_CLOSED, CREDIT_LIMIT_EXCEEDED, INVOICE_NOT_POSTED, ALLOCATION_EXCEEDS_OUTSTANDING",
          "VOUCHER_VERSION_CONFLICT",
          "This voucher was changed by someone else. Reload it and try again.",
          { version: "Out of date" },
        ),
      },
    },
    delete: {
      tags,
      summary: "Delete a draft",
      description:
        "Drafts only; a posted voucher is cancelled instead. Needs voucher.delete.",
      security,
      parameters: [branchHeader, voucherIdParam],
      responses: {
        204: { description: "Deleted" },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.delete"),
        404: notFound,
        409: errorResponse(
          "Not a draft",
          "VOUCHER_NOT_DRAFT",
          "Only drafts can be deleted. Cancel a posted voucher instead.",
        ),
      },
    },
  },
  "/vouchers/{voucherId}/cancel": {
    post: {
      tags,
      summary: "Cancel a posted voucher",
      description:
        "Needs a reason. In one transaction: adds a reversing ledger row for every row (the originals stay), releases the invoices a receipt or payment settled, and marks the voucher cancelled. The number stays used. Refused when the voucher date is locked, and for an invoice that still has payments linked to it. Needs voucher.cancel.",
      security,
      parameters: [branchHeader, voucherIdParam],
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["reason"],
            additionalProperties: false,
            properties: {
              reason: { type: "string", minLength: 3, maxLength: 500 },
              version: { type: "integer" },
            },
          },
          { reason: "Raised against the wrong customer", version: 1 },
        ),
      },
      responses: {
        200: { description: "OK", content: json(ref("Voucher")) },
        400: errorResponse(
          "Codes: VALIDATION_ERROR",
          "VALIDATION_ERROR",
          "Request validation failed",
          { reason: "Reason is required" },
        ),
        401: unauthorized,
        403: forbidden("voucher.cancel"),
        404: notFound,
        409: errorResponse(
          "Codes: VOUCHER_HAS_LINKED_PAYMENTS, VOUCHER_NOT_POSTED, VOUCHER_ALREADY_CANCELLED, VOUCHER_VERSION_CONFLICT, PERIOD_LOCKED, FINANCIAL_YEAR_CLOSED",
          "VOUCHER_HAS_LINKED_PAYMENTS",
          "Linked to DXB-RV-2026-00001. Remove the invoice from them or cancel them first.",
          {
            status:
              "Linked to DXB-RV-2026-00001. Remove the invoice from them or cancel them first.",
          },
        ),
      },
    },
  },
  "/vouchers/{voucherId}/copy": {
    post: {
      tags,
      summary: "Copy as a new draft",
      description:
        "Creates a draft with the same party, lines or entries, dated `date` (default today). Receipt / payment links to invoices are not copied. The masters are checked again. Needs voucher.create.",
      security,
      parameters: [branchHeader, voucherIdParam],
      requestBody: {
        required: false,
        content: json(
          {
            type: "object",
            additionalProperties: false,
            properties: { date: { type: "string", format: "date" } },
          },
          { date: "2026-12-15" },
        ),
      },
      responses: {
        201: { description: "Created", content: json(ref("Voucher")) },
        400: validationError,
        401: unauthorized,
        403: forbidden("voucher.create"),
        404: notFound,
      },
    },
  },
  "/vouchers/bulk-post": {
    post: {
      tags,
      summary: "Post several drafts",
      description:
        "Posts up to 50 drafts one by one, each in its own transaction, so one failure doesn't stop the others. Returns a result per voucher. Under maker-checker, your own drafts fail with SELF_APPROVAL_NOT_ALLOWED. Needs voucher.post.",
      security,
      parameters: [branchHeader],
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["voucherIds"],
            additionalProperties: false,
            properties: {
              voucherIds: {
                type: "array",
                minItems: 1,
                maxItems: 50,
                items: { type: "string" },
              },
            },
          },
          { voucherIds: ["…", "…"] },
        ),
      },
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                posted: { type: "integer" },
                failed: { type: "integer" },
                results: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      voucherId: { type: "string" },
                      ok: { type: "boolean" },
                      number: { type: "string", nullable: true },
                      error: {
                        type: "object",
                        nullable: true,
                        properties: {
                          code: { type: "string" },
                          message: { type: "string" },
                          fields: {
                            type: "object",
                            additionalProperties: { type: "string" },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            {
              posted: 1,
              failed: 1,
              results: [
                {
                  voucherId: "…",
                  ok: true,
                  number: "DXB-SI-2026-00002",
                  error: null,
                },
                {
                  voucherId: "…",
                  ok: false,
                  number: null,
                  error: {
                    code: "PERIOD_LOCKED",
                    message: "The books are locked up to 2026-11-30",
                    fields: { date: "The books are locked up to 2026-11-30" },
                  },
                },
              ],
            },
          ),
        },
        400: errorResponse(
          "Codes: VALIDATION_ERROR",
          "VALIDATION_ERROR",
          "Request validation failed",
          { voucherIds: "Post at most 50 vouchers at a time" },
        ),
        401: unauthorized,
        403: forbidden("voucher.post"),
      },
    },
  },
};
