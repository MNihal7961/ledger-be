import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Users"];
const security = [{ bearerAuth: [] }];

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const userIdParam: OpenAPIV3.ParameterObject = {
  name: "userId",
  in: "path",
  required: true,
  schema: { type: "string" },
};
const forbidden = (permission: string) =>
  errorResponse(
    `Needs ${permission} from a global role. Codes: AUTH_PERMISSION_DENIED, USER_MANAGE_DENIED (the user has permissions you don't have)`,
    "AUTH_PERMISSION_DENIED",
    `You do not have the "${permission}" permission`,
  );
const notFound = errorResponse(
  "User not found",
  "USER_NOT_FOUND",
  "User not found",
);
const nullableRef = {
  type: "object",
  nullable: true,
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    name: { type: "string" },
  },
} as const;

export const userSchemas: Record<string, OpenAPIV3.SchemaObject> = {
  UserAssignment: {
    type: "object",
    properties: {
      id: { type: "string" },
      scope: { type: "string", enum: ["global", "branch"] },
      company: nullableRef,
      branch: nullableRef,
      role: {
        type: "object",
        properties: { id: { type: "string" }, name: { type: "string" } },
      },
      isActive: { type: "boolean" },
    },
  },
  UserWithRoles: {
    allOf: [
      ref("User"),
      {
        type: "object",
        properties: {
          assignments: { type: "array", items: ref("UserAssignment") },
        },
      },
    ],
  },
};

export const userPaths: OpenAPIV3.PathsObject = {
  "/users": {
    get: {
      tags,
      summary: "List users with their roles",
      description: "Needs user.view or user.manage. Server-side pagination.",
      security,
      parameters: [
        { name: "page", in: "query", schema: { type: "integer", default: 1 } },
        {
          name: "limit",
          in: "query",
          schema: { type: "integer", default: 20, maximum: 100 },
        },
        {
          name: "search",
          in: "query",
          description: "Matches name or email",
          schema: { type: "string" },
        },
        {
          name: "status",
          in: "query",
          schema: { type: "string", enum: ["active", "inactive", "suspended"] },
        },
      ],
      responses: {
        200: {
          description: "OK",
          content: json({
            type: "object",
            properties: {
              users: { type: "array", items: ref("UserWithRoles") },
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
          }),
        },
        401: unauthorized,
        403: forbidden("user.view"),
      },
    },
    post: {
      tags,
      summary: "Create a user",
      description:
        "Needs user.manage. The user has no roles until you set them with PUT /users/{userId}/roles.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["name", "email", "password"],
            properties: {
              name: { type: "string" },
              email: { type: "string", format: "email" },
              password: { type: "string" },
              phone: { type: "string", nullable: true },
              status: {
                type: "string",
                enum: ["active", "inactive", "suspended"],
                default: "active",
              },
            },
          },
          { name: "Sara", email: "sara@ledger.com", password: "Welcome@123" },
        ),
      },
      responses: {
        201: { description: "Created", content: json(ref("UserWithRoles")) },
        400: errorResponse(
          "Invalid input",
          "VALIDATION_ERROR",
          "Request validation failed",
          { password: "Password must contain a number" },
        ),
        401: unauthorized,
        403: forbidden("user.manage"),
        409: errorResponse(
          "Email already in use",
          "USER_EMAIL_TAKEN",
          "Email is already in use",
          { email: "Already in use" },
        ),
      },
    },
  },
  "/users/{userId}": {
    parameters: [userIdParam],
    get: {
      tags,
      summary: "Get a user with their roles",
      security,
      responses: {
        200: { description: "OK", content: json(ref("UserWithRoles")) },
        401: unauthorized,
        403: forbidden("user.view"),
        404: notFound,
      },
    },
    patch: {
      tags,
      summary: "Update a user",
      description:
        "Needs user.manage. Send only the fields to change. Setting status to inactive or suspended logs the user out everywhere. You can't change your own status.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            properties: {
              name: { type: "string" },
              phone: { type: "string", nullable: true },
              status: {
                type: "string",
                enum: ["active", "inactive", "suspended"],
              },
            },
          },
          { status: "suspended" },
        ),
      },
      responses: {
        200: { description: "OK", content: json(ref("UserWithRoles")) },
        400: errorResponse(
          "Codes: VALIDATION_ERROR, CANNOT_CHANGE_OWN_STATUS",
          "CANNOT_CHANGE_OWN_STATUS",
          "You cannot change your own status",
          { status: "You cannot change your own status" },
        ),
        401: unauthorized,
        403: forbidden("user.manage"),
        404: notFound,
      },
    },
  },
  "/users/{userId}/roles": {
    parameters: [userIdParam],
    put: {
      tags,
      summary: "Replace a user's roles",
      description:
        "Needs user.manage. Sends the full list: at most one role per branch and one global role (`branchId: null`, applies in every branch). An empty list removes all roles. You can't change your own roles, or assign a role with permissions you don't have.",
      security,
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["assignments"],
            properties: {
              assignments: {
                type: "array",
                items: {
                  type: "object",
                  required: ["branchId", "roleId"],
                  properties: {
                    branchId: { type: "string", nullable: true },
                    roleId: { type: "string" },
                  },
                },
              },
            },
          },
          {
            assignments: [
              { branchId: "<DXB branch id>", roleId: "<Accountant role id>" },
              { branchId: "<AUH branch id>", roleId: "<Viewer role id>" },
            ],
          },
        ),
      },
      responses: {
        200: { description: "OK", content: json(ref("UserWithRoles")) },
        400: errorResponse(
          "Codes: VALIDATION_ERROR (duplicate branch, unknown branch or role), CANNOT_CHANGE_OWN_ROLES",
          "VALIDATION_ERROR",
          "Request validation failed",
          { "assignments.1.branchId": "Only one role per branch" },
        ),
        401: unauthorized,
        403: errorResponse(
          "Codes: AUTH_PERMISSION_DENIED, USER_MANAGE_DENIED, ROLE_ASSIGNMENT_DENIED",
          "ROLE_ASSIGNMENT_DENIED",
          "You cannot assign a role with permissions you don't have",
        ),
        404: notFound,
      },
    },
  },
};
