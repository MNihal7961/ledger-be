import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Masters"];
const security = [{ bearerAuth: [] }];

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
const date = { type: "string", format: "date-time" } as const;
const amount = (example: string) =>
  ({
    type: "string",
    example,
    description: "Decimal string, 2 places",
  }) as const;

const branchHeader: OpenAPIV3.ParameterObject = {
  name: "X-Branch-Id",
  in: "header",
  required: true,
  description: "Selected branch; masters belong to its company",
  schema: str,
};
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
const pageParams = [
  query("page", { type: "integer", default: 1 }),
  query("limit", { type: "integer", default: 20, maximum: 100 }),
];
const isActiveParam = query("isActive", {
  type: "string",
  enum: ["true", "false"],
});
const searchParam = (fields: string) =>
  query("search", str, `Matches ${fields}`);

const forbidden = errorResponse(
  "Codes: AUTH_PERMISSION_DENIED (needs master.view / master.manage in this branch), BRANCH_ACCESS_DENIED, BRANCH_INACTIVE",
  "AUTH_PERMISSION_DENIED",
  'You do not have the "master.manage" permission',
);
const badRequest = errorResponse(
  "Codes: VALIDATION_ERROR, BRANCH_REQUIRED, INVALID_BRANCH_ID",
  "VALIDATION_ERROR",
  "Request validation failed",
  { price: "Enter an amount of 0 or more with up to 2 decimals" },
);
const pagination = {
  type: "object",
  properties: {
    page: { type: "integer" },
    limit: { type: "integer" },
    total: { type: "integer" },
    totalPages: { type: "integer" },
  },
} as const;

type Master = {
  path: string;
  idParam: string;
  schema: string;
  label: string;
  notFound: string;
  conflict: string;
  listParams: OpenAPIV3.ParameterObject[];
  listKey: string;
  paginated: boolean;
  createBody: OpenAPIV3.SchemaObject;
  createExample: object;
  updateBody: OpenAPIV3.SchemaObject;
  updateExample: object;
  updateNotes: string;
};

const masterPaths = (m: Master): OpenAPIV3.PathsObject => {
  const listSchema: OpenAPIV3.SchemaObject = {
    type: "object",
    properties: {
      [m.listKey]: { type: "array", items: ref(m.schema) },
      ...(m.paginated ? { pagination } : {}),
    },
  };
  const notFound = errorResponse(
    `${m.label} not found`,
    m.notFound,
    `${m.label} not found`,
  );
  return {
    [m.path]: {
      parameters: [branchHeader],
      get: {
        tags,
        summary: `List ${m.listKey}`,
        security,
        parameters: m.listParams,
        responses: {
          200: { description: "OK", content: json(listSchema) },
          400: badRequest,
          401: unauthorized,
          403: forbidden,
        },
      },
      post: {
        tags,
        summary: `Create a ${m.label.toLowerCase()}`,
        security,
        requestBody: {
          required: true,
          content: json(m.createBody, m.createExample),
        },
        responses: {
          201: { description: "Created", content: json(ref(m.schema)) },
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          409: errorResponse(
            `Code already in use. Code: ${m.conflict}`,
            m.conflict,
            `${m.label} code is already in use`,
            { code: "Already in use" },
          ),
        },
      },
    },
    [`${m.path}/{${m.idParam}}`]: {
      parameters: [
        branchHeader,
        { name: m.idParam, in: "path", required: true, schema: str },
      ],
      get: {
        tags,
        summary: `Get a ${m.label.toLowerCase()}`,
        security,
        responses: {
          200: { description: "OK", content: json(ref(m.schema)) },
          401: unauthorized,
          403: forbidden,
          404: notFound,
        },
      },
      patch: {
        tags,
        summary: `Update a ${m.label.toLowerCase()}`,
        description: `Send only the fields to change. ${m.updateNotes}`,
        security,
        requestBody: {
          required: true,
          content: json(m.updateBody, m.updateExample),
        },
        responses: {
          200: { description: "OK", content: json(ref(m.schema)) },
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          404: notFound,
        },
      },
    },
  };
};

const ACCOUNT_GROUPS = ["asset", "liability", "equity", "income", "expense"];

export const masterSchemas: Record<string, OpenAPIV3.SchemaObject> = {
  Account: {
    type: "object",
    properties: {
      id: str,
      code: { type: "string", example: "1000" },
      name: { type: "string", example: "Cash" },
      group: { type: "string", enum: ACCOUNT_GROUPS },
      normalBalance: { type: "string", enum: ["debit", "credit"] },
      systemKey: { type: "string", nullable: true, example: "CASH" },
      isSystem: bool,
      isCashBank: bool,
      description: str,
      isActive: bool,
      createdAt: date,
      updatedAt: date,
    },
  },
  Tax: {
    type: "object",
    properties: {
      id: str,
      code: { type: "string", example: "VAT5" },
      name: { type: "string", example: "VAT 5%" },
      rate: { type: "number", example: 5 },
      isActive: bool,
      createdAt: date,
      updatedAt: date,
    },
  },
  Party: {
    type: "object",
    properties: {
      id: str,
      type: { type: "string", enum: ["customer", "supplier"] },
      code: { type: "string", example: "C001" },
      name: { type: "string", example: "Al Noor Trading" },
      email: str,
      phone: str,
      address: str,
      trn: str,
      currency: {
        type: "string",
        example: "AED",
        description:
          "Invoices, receipts and payments with this party are in this currency",
      },
      creditLimit: {
        ...amount("50000.00"),
        nullable: true,
        description: "null = no limit, in the base currency",
      },
      isActive: bool,
      createdAt: date,
      updatedAt: date,
    },
  },
  Item: {
    type: "object",
    properties: {
      id: str,
      code: { type: "string", example: "ITEM-A" },
      name: { type: "string", example: "Item A" },
      unit: { type: "string", example: "pcs" },
      price: amount("125.50"),
      tax: {
        type: "object",
        properties: {
          id: str,
          code: str,
          name: str,
          rate: { type: "number" },
        },
      },
      description: str,
      isActive: bool,
      createdAt: date,
      updatedAt: date,
    },
  },
};

const amountInput: OpenAPIV3.SchemaObject = {
  oneOf: [{ type: "string" }, { type: "number" }],
  description: 'Up to 2 decimals, e.g. "125.50"',
};

export const masterPathsDocs: OpenAPIV3.PathsObject = {
  ...masterPaths({
    path: "/accounts",
    idParam: "accountId",
    schema: "Account",
    label: "Account",
    notFound: "ACCOUNT_NOT_FOUND",
    conflict: "ACCOUNT_CODE_TAKEN",
    listKey: "accounts",
    paginated: false,
    listParams: [
      query("group", { type: "string", enum: ACCOUNT_GROUPS }),
      isActiveParam,
      query("isCashBank", { type: "string", enum: ["true", "false"] }),
      searchParam("code or name"),
    ],
    createBody: {
      type: "object",
      required: ["code", "name", "group"],
      properties: {
        code: str,
        name: str,
        group: { type: "string", enum: ACCOUNT_GROUPS },
        isCashBank: { type: "boolean", description: "Asset accounts only" },
        description: str,
      },
    },
    createExample: {
      code: "1020",
      name: "Bank - Emirates NBD",
      group: "asset",
      isCashBank: true,
    },
    updateBody: {
      type: "object",
      properties: {
        name: str,
        group: { type: "string", enum: ACCOUNT_GROUPS },
        isCashBank: bool,
        description: str,
        isActive: bool,
      },
    },
    updateExample: { name: "Petty Cash" },
    updateNotes:
      "`code` can't change. System accounts can be renamed but keep their group, cash/bank flag and active status (`400 ACCOUNT_SYSTEM_LOCKED`). Duplicate name: `409 ACCOUNT_NAME_TAKEN`.",
  }),
  ...masterPaths({
    path: "/taxes",
    idParam: "taxId",
    schema: "Tax",
    label: "Tax",
    notFound: "TAX_NOT_FOUND",
    conflict: "TAX_CODE_TAKEN",
    listKey: "taxes",
    paginated: false,
    listParams: [isActiveParam],
    createBody: {
      type: "object",
      required: ["code", "name", "rate"],
      properties: {
        code: str,
        name: str,
        rate: {
          oneOf: [{ type: "number" }, { type: "string" }],
          description: "Percent, 0–100",
        },
      },
    },
    createExample: { code: "VAT15", name: "VAT 15%", rate: 15 },
    updateBody: { type: "object", properties: { name: str, isActive: bool } },
    updateExample: { isActive: false },
    updateNotes:
      "`code` and `rate` can't change: create a new tax for a new rate. Deactivating a tax that active items use: `409 TAX_IN_USE`.",
  }),
  ...masterPaths({
    path: "/parties",
    idParam: "partyId",
    schema: "Party",
    label: "Party",
    notFound: "PARTY_NOT_FOUND",
    conflict: "PARTY_CODE_TAKEN",
    listKey: "parties",
    paginated: true,
    listParams: [
      ...pageParams,
      query("type", { type: "string", enum: ["customer", "supplier"] }),
      isActiveParam,
      searchParam("code, name or email"),
    ],
    createBody: {
      type: "object",
      required: ["type", "code", "name"],
      properties: {
        type: { type: "string", enum: ["customer", "supplier"] },
        code: str,
        name: str,
        email: str,
        phone: str,
        address: str,
        trn: str,
        currency: {
          type: "string",
          example: "USD",
          description:
            "3-letter code. Default: the company's base currency. Can't change later.",
        },
        creditLimit: {
          ...amountInput,
          nullable: true,
          description: "null = no limit, in the base currency",
        },
      },
    },
    createExample: {
      type: "customer",
      code: "C003",
      name: "Marina Stores",
      creditLimit: "25000",
    },
    updateBody: {
      type: "object",
      properties: {
        name: str,
        email: str,
        phone: str,
        address: str,
        trn: str,
        creditLimit: { ...amountInput, nullable: true },
        isActive: bool,
      },
    },
    updateExample: { creditLimit: "30000.00" },
    updateNotes: "`type`, `code` and `currency` can't change.",
  }),
  ...masterPaths({
    path: "/items",
    idParam: "itemId",
    schema: "Item",
    label: "Item",
    notFound: "ITEM_NOT_FOUND",
    conflict: "ITEM_CODE_TAKEN",
    listKey: "items",
    paginated: true,
    listParams: [...pageParams, isActiveParam, searchParam("code or name")],
    createBody: {
      type: "object",
      required: ["code", "name", "price", "taxId"],
      properties: {
        code: str,
        name: str,
        unit: { type: "string", default: "pcs" },
        price: amountInput,
        taxId: {
          type: "string",
          description: "An active tax of the same company",
        },
        description: str,
      },
    },
    createExample: {
      code: "ITEM-D",
      name: "Item D",
      price: "45.00",
      taxId: "<VAT5 tax id>",
    },
    updateBody: {
      type: "object",
      properties: {
        name: str,
        unit: str,
        price: amountInput,
        taxId: str,
        description: str,
        isActive: bool,
      },
    },
    updateExample: { price: "130.00" },
    updateNotes:
      "`code` can't change. An unknown or inactive tax: `400` on `fields.taxId`.",
  }),
};
