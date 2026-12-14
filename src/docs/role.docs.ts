import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const forbidden = errorResponse(
  "Needs the permission.manage permission from a global role. Codes: AUTH_PERMISSION_DENIED, AUTH_ACCOUNT_INACTIVE, AUTH_ACCOUNT_SUSPENDED",
  "AUTH_PERMISSION_DENIED",
  'You do not have the "permission.manage" permission',
);

export const roleSchemas: Record<string, OpenAPIV3.SchemaObject> = {
  Permission: {
    type: "object",
    properties: {
      id: { type: "string" },
      key: { type: "string", example: "voucher.post" },
      module: { type: "string", example: "voucher" },
      action: { type: "string", example: "post" },
      description: { type: "string", example: "Post vouchers to the ledger" },
    },
  },
  Role: {
    type: "object",
    properties: {
      id: { type: "string" },
      name: { type: "string", example: "Accountant" },
      description: { type: "string" },
      isSystem: { type: "boolean" },
      editable: {
        type: "boolean",
        description: "false for Admin, which always has every permission",
      },
      permissions: {
        type: "array",
        items: { type: "string" },
        example: ["report.view", "voucher.post"],
      },
    },
  },
};

export const rolePaths: OpenAPIV3.PathsObject = {
  "/permissions": {
    get: {
      tags: ["Roles & permissions"],
      summary: "Permission catalog (columns of the tick grid)",
      security: [{ bearerAuth: [] }],
      responses: {
        200: {
          description: "OK",
          content: json({
            type: "object",
            properties: {
              permissions: {
                type: "array",
                items: { $ref: "#/components/schemas/Permission" },
              },
            },
          }),
        },
        401: unauthorized,
        403: forbidden,
      },
    },
  },
  "/roles": {
    get: {
      tags: ["Roles & permissions"],
      summary: "Roles with their permission keys (rows of the tick grid)",
      description:
        "Needs permission.manage or user.manage (to pick roles when assigning them).",
      security: [{ bearerAuth: [] }],
      responses: {
        200: {
          description: "OK",
          content: json({
            type: "object",
            properties: {
              roles: {
                type: "array",
                items: { $ref: "#/components/schemas/Role" },
              },
            },
          }),
        },
        401: unauthorized,
        403: forbidden,
      },
    },
  },
  "/roles/{roleId}/permissions": {
    put: {
      tags: ["Roles & permissions"],
      summary: "Replace a role's permissions",
      description:
        "Sends the full list of ticked permission keys for the role. Takes effect on the next request of every user with this role. The Admin role cannot be edited.",
      security: [{ bearerAuth: [] }],
      parameters: [
        {
          name: "roleId",
          in: "path",
          required: true,
          schema: { type: "string" },
        },
      ],
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["permissions"],
            properties: {
              permissions: { type: "array", items: { type: "string" } },
            },
          },
          { permissions: ["voucher.view", "voucher.create", "report.view"] },
        ),
      },
      responses: {
        200: {
          description: "Updated role",
          content: json({ $ref: "#/components/schemas/Role" }),
        },
        400: errorResponse(
          "Invalid input, unknown permission key, or the Admin role. Codes: VALIDATION_ERROR, ROLE_LOCKED",
          "VALIDATION_ERROR",
          "Request validation failed",
          { permissions: "Unknown permission: voucher.approve" },
        ),
        401: unauthorized,
        403: forbidden,
        404: errorResponse(
          "Role not found",
          "ROLE_NOT_FOUND",
          "Role not found",
        ),
      },
    },
  },
};
