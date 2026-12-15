import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Companies & branches"];
const security = [{ bearerAuth: [] }];

const forbidden = errorResponse(
  "Needs the company.manage permission from a global role",
  "AUTH_PERMISSION_DENIED",
  'You do not have the "company.manage" permission',
);
const validation = errorResponse(
  "Invalid input. Code: VALIDATION_ERROR",
  "VALIDATION_ERROR",
  "Request validation failed",
  { code: "Code must be 2–5 letters or digits, e.g. DXB" },
);
const companyNotFound = errorResponse(
  "Company not found",
  "COMPANY_NOT_FOUND",
  "Company not found",
);
const branchNotFound = errorResponse(
  "Branch not found",
  "BRANCH_NOT_FOUND",
  "Branch not found",
);

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const pathId = (name: string): OpenAPIV3.ParameterObject => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string" },
});
const list = (key: string, schema: string) =>
  json({
    type: "object",
    properties: { [key]: { type: "array", items: ref(schema) } },
  });

export const companySchemas: Record<string, OpenAPIV3.SchemaObject> = {
  Company: {
    type: "object",
    properties: {
      id: { type: "string" },
      name: { type: "string", example: "Demo Trading LLC" },
      code: { type: "string", example: "DEMO" },
      baseCurrency: { type: "string", example: "AED" },
      trn: { type: "string", description: "Tax registration number" },
      address: { type: "string" },
      phone: { type: "string" },
      email: { type: "string" },
      isActive: { type: "boolean" },
      lockDate: {
        type: "string",
        format: "date",
        nullable: true,
        description: "Set through PUT /periods/lock-date",
      },
      makerChecker: {
        type: "boolean",
        description:
          "When true, nobody can post (approve) a voucher they created or last edited, and save-and-post is off",
      },
      createdAt: { type: "string", format: "date-time" },
      updatedAt: { type: "string", format: "date-time" },
    },
  },
  Branch: {
    type: "object",
    properties: {
      id: { type: "string" },
      companyId: { type: "string" },
      name: { type: "string", example: "Dubai" },
      code: {
        type: "string",
        example: "DXB",
        description: "Used in voucher numbers; cannot change",
      },
      address: { type: "string" },
      phone: { type: "string" },
      isActive: { type: "boolean" },
      createdAt: { type: "string", format: "date-time" },
      updatedAt: { type: "string", format: "date-time" },
    },
  },
  MyBranch: {
    type: "object",
    properties: {
      id: { type: "string" },
      code: { type: "string", example: "DXB" },
      name: { type: "string", example: "Dubai" },
      company: {
        type: "object",
        properties: {
          id: { type: "string" },
          code: { type: "string" },
          name: { type: "string" },
          baseCurrency: { type: "string", example: "AED" },
          makerChecker: {
            type: "boolean",
            description:
              "Vouchers are saved as drafts and posted by another user",
          },
        },
      },
      roles: {
        type: "array",
        items: { type: "string" },
        example: ["Accountant"],
      },
      permissions: {
        type: "array",
        items: { type: "string" },
        example: ["report.view", "voucher.create", "voucher.post"],
      },
    },
  },
};

const companyBody = json(
  {
    type: "object",
    required: ["name", "code"],
    properties: {
      name: { type: "string" },
      code: {
        type: "string",
        description: "2–10 letters or digits; cannot change",
      },
      baseCurrency: {
        type: "string",
        default: "AED",
        description: "Cannot change",
      },
      trn: { type: "string" },
      address: { type: "string" },
      phone: { type: "string" },
      email: { type: "string" },
      makerChecker: { type: "boolean", default: false },
    },
  },
  { name: "Demo Trading LLC", code: "DEMO", baseCurrency: "AED" },
);

const branchBody = json(
  {
    type: "object",
    required: ["name", "code"],
    properties: {
      name: { type: "string" },
      code: {
        type: "string",
        description: "2–5 letters or digits; cannot change",
      },
      address: { type: "string" },
      phone: { type: "string" },
    },
  },
  { name: "Dubai", code: "DXB" },
);

export const companyPaths: OpenAPIV3.PathsObject = {
  "/companies": {
    get: {
      tags,
      summary: "List companies",
      security,
      responses: {
        200: { description: "OK", content: list("companies", "Company") },
        401: unauthorized,
        403: forbidden,
      },
    },
    post: {
      tags,
      summary: "Create a company",
      security,
      requestBody: { required: true, content: companyBody },
      responses: {
        201: { description: "Created", content: json(ref("Company")) },
        400: validation,
        401: unauthorized,
        403: forbidden,
        409: errorResponse(
          "Codes: COMPANY_CODE_TAKEN, COMPANY_NAME_TAKEN",
          "COMPANY_CODE_TAKEN",
          "Company code is already in use",
          { code: "Already in use" },
        ),
      },
    },
  },
  "/companies/{companyId}": {
    parameters: [pathId("companyId")],
    get: {
      tags,
      summary: "Get a company",
      security,
      responses: {
        200: { description: "OK", content: json(ref("Company")) },
        401: unauthorized,
        403: forbidden,
        404: companyNotFound,
      },
    },
    patch: {
      tags,
      summary: "Update a company",
      description:
        "Send only the fields to change. `code` and `baseCurrency` cannot change. `isActive: false` blocks access to all its branches.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            properties: {
              name: { type: "string" },
              trn: { type: "string" },
              address: { type: "string" },
              phone: { type: "string" },
              email: { type: "string" },
              isActive: { type: "boolean" },
              makerChecker: {
                type: "boolean",
                description: "Turn the maker–checker approval rule on or off",
              },
            },
          },
          { trn: "100123456700003", makerChecker: true },
        ),
      },
      responses: {
        200: { description: "OK", content: json(ref("Company")) },
        400: validation,
        401: unauthorized,
        403: forbidden,
        404: companyNotFound,
        409: errorResponse(
          "Code: COMPANY_NAME_TAKEN",
          "COMPANY_NAME_TAKEN",
          "Company name is already in use",
          { name: "Already in use" },
        ),
      },
    },
  },
  "/companies/{companyId}/branches": {
    parameters: [pathId("companyId")],
    get: {
      tags,
      summary: "List a company's branches",
      security,
      responses: {
        200: { description: "OK", content: list("branches", "Branch") },
        401: unauthorized,
        403: forbidden,
        404: companyNotFound,
      },
    },
    post: {
      tags,
      summary: "Create a branch",
      security,
      requestBody: { required: true, content: branchBody },
      responses: {
        201: { description: "Created", content: json(ref("Branch")) },
        400: validation,
        401: unauthorized,
        403: forbidden,
        404: companyNotFound,
        409: errorResponse(
          "Codes: BRANCH_CODE_TAKEN, BRANCH_NAME_TAKEN",
          "BRANCH_CODE_TAKEN",
          "This company already has a branch with this code",
          { code: "Already in use" },
        ),
      },
    },
  },
  "/branches/mine": {
    get: {
      tags,
      summary: "Branches the current user can switch to",
      description:
        "For the branch switcher: each active branch the user has a role in (every active branch for a global role), with the roles and permissions that apply there. Send the chosen `id` as the `X-Branch-Id` header.",
      security,
      responses: {
        200: { description: "OK", content: list("branches", "MyBranch") },
        401: unauthorized,
      },
    },
  },
  "/branches/{branchId}": {
    parameters: [pathId("branchId")],
    get: {
      tags,
      summary: "Get a branch",
      security,
      responses: {
        200: { description: "OK", content: json(ref("Branch")) },
        401: unauthorized,
        403: forbidden,
        404: branchNotFound,
      },
    },
    patch: {
      tags,
      summary: "Update a branch",
      description:
        "Send only the fields to change. `code` cannot change. `isActive: false` blocks access to the branch.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            properties: {
              name: { type: "string" },
              address: { type: "string" },
              phone: { type: "string" },
              isActive: { type: "boolean" },
            },
          },
          { phone: "+971 4 000 0000" },
        ),
      },
      responses: {
        200: { description: "OK", content: json(ref("Branch")) },
        400: validation,
        401: unauthorized,
        403: forbidden,
        404: branchNotFound,
        409: errorResponse(
          "Code: BRANCH_NAME_TAKEN",
          "BRANCH_NAME_TAKEN",
          "This company already has a branch with this name",
          { name: "Already in use" },
        ),
      },
    },
  },
};
