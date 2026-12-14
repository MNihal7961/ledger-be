import type { OpenAPIV3 } from "openapi-types";

export const json = (
  schema: OpenAPIV3.SchemaObject | OpenAPIV3.ReferenceObject,
  example?: unknown,
) => ({
  "application/json": { schema, ...(example === undefined ? {} : { example }) },
});

export const errorResponse = (
  description: string,
  code: string,
  message: string,
  fields: object = {},
) => ({
  description,
  content: json(
    { $ref: "#/components/schemas/Error" },
    { error: { code, message, fields } },
  ),
});

export const unauthorized = errorResponse(
  "Missing, invalid or expired access token, or the session was revoked. Codes: AUTH_TOKEN_MISSING, AUTH_TOKEN_INVALID, AUTH_TOKEN_EXPIRED, AUTH_SESSION_INVALID, AUTH_SESSION_EXPIRED, AUTH_SESSION_REVOKED",
  "AUTH_TOKEN_EXPIRED",
  "Access token has expired",
);

const accountDisabled = errorResponse(
  "Account is inactive or suspended. Codes: AUTH_ACCOUNT_INACTIVE, AUTH_ACCOUNT_SUSPENDED",
  "AUTH_ACCOUNT_SUSPENDED",
  "Your account is suspended. Contact an administrator.",
);

const originNotAllowed = errorResponse(
  "Browser request from an origin outside CORS_ORIGINS",
  "AUTH_ORIGIN_NOT_ALLOWED",
  "Request origin is not allowed",
);

const message = (text: string) => ({
  description: "OK",
  content: json(
    { type: "object", properties: { message: { type: "string" } } },
    { message: text },
  ),
});

export const authSchemas: Record<string, OpenAPIV3.SchemaObject> = {
  User: {
    type: "object",
    properties: {
      id: { type: "string", example: "6650c0f2a1b2c3d4e5f60718" },
      name: { type: "string", example: "Administrator" },
      email: { type: "string", format: "email", example: "admin@ledger.com" },
      phone: { type: "string", nullable: true, example: null },
      status: { type: "string", enum: ["active", "inactive", "suspended"] },
      isEmailVerified: { type: "boolean" },
      lastLoginAt: { type: "string", format: "date-time", nullable: true },
      createdAt: { type: "string", format: "date-time" },
      updatedAt: { type: "string", format: "date-time" },
    },
  },
  RoleAssignment: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["global", "branch"] },
      companyId: { type: "string", nullable: true },
      branchId: { type: "string", nullable: true },
      role: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string", example: "Accountant" },
        },
      },
      permissions: {
        type: "array",
        items: { type: "string" },
        example: ["report.view", "voucher.create"],
      },
    },
  },
  AccessToken: {
    type: "object",
    properties: {
      accessToken: { type: "string" },
      tokenType: { type: "string", example: "Bearer" },
      expiresIn: {
        type: "integer",
        description: "Seconds until the access token expires",
        example: 900,
      },
    },
  },
};

export const authPaths: OpenAPIV3.PathsObject = {
  "/auth/login": {
    post: {
      tags: ["Auth"],
      summary: "Log in",
      description:
        "Returns a short-lived access token and sets the refresh token in an HttpOnly `refreshToken` cookie (path `/api/auth`). The refresh token is never in the response body.",
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["email", "password"],
            properties: {
              email: { type: "string", format: "email" },
              password: { type: "string" },
            },
          },
          { email: "admin@ledger.com", password: "Admin@123" },
        ),
      },
      responses: {
        200: {
          description:
            "Logged in. Set-Cookie: refreshToken=…; HttpOnly; Path=/api/auth",
          content: json({
            allOf: [
              { $ref: "#/components/schemas/AccessToken" },
              {
                type: "object",
                properties: { user: { $ref: "#/components/schemas/User" } },
              },
            ],
          }),
        },
        400: errorResponse(
          "Invalid request body",
          "VALIDATION_ERROR",
          "Request validation failed",
          {
            email: "Enter a valid email address",
          },
        ),
        401: errorResponse(
          "Wrong email or password",
          "AUTH_INVALID_CREDENTIALS",
          "Invalid email or password",
        ),
        403: accountDisabled,
      },
    },
  },
  "/auth/refresh": {
    post: {
      tags: ["Auth"],
      summary: "Get a new access token",
      description:
        "Uses the `refreshToken` cookie. Rotates it: the response sets a new cookie and the old token stops working. Presenting an already-rotated token revokes the whole session.",
      security: [{ refreshCookie: [] }],
      responses: {
        200: {
          description:
            "New access token; Set-Cookie carries the rotated refresh token",
          content: json({ $ref: "#/components/schemas/AccessToken" }),
        },
        401: errorResponse(
          "Refresh failed; the cookie is cleared. Codes: AUTH_REFRESH_TOKEN_MISSING, AUTH_REFRESH_TOKEN_INVALID, AUTH_REFRESH_TOKEN_EXPIRED, AUTH_REFRESH_TOKEN_REUSED, AUTH_SESSION_REVOKED",
          "AUTH_REFRESH_TOKEN_REUSED",
          "Refresh token was already used. Please log in again.",
        ),
        403: originNotAllowed,
        409: errorResponse(
          "Another request refreshed this session a moment ago (e.g. a second tab). Retry: the browser already has the new cookie.",
          "AUTH_REFRESH_CONFLICT",
          "The session was just refreshed by another request. Retry with the latest refresh cookie.",
        ),
      },
    },
  },
  "/auth/logout": {
    post: {
      tags: ["Auth"],
      summary: "Log out of this session",
      description:
        "Revokes the session of the `refreshToken` cookie and clears the cookie. Succeeds even without a cookie.",
      security: [{ refreshCookie: [] }],
      responses: { 200: message("Logged out"), 403: originNotAllowed },
    },
  },
  "/auth/logout-all": {
    post: {
      tags: ["Auth"],
      summary: "Log out of every session",
      security: [{ bearerAuth: [] }],
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                message: { type: "string" },
                revokedSessions: { type: "integer" },
              },
            },
            { message: "Logged out of all sessions", revokedSessions: 3 },
          ),
        },
        401: unauthorized,
        403: accountDisabled,
      },
    },
  },
  "/auth/me": {
    get: {
      tags: ["Auth"],
      summary: "Current user with roles and permissions",
      security: [{ bearerAuth: [] }],
      responses: {
        200: {
          description: "OK",
          content: json({
            type: "object",
            properties: {
              user: { $ref: "#/components/schemas/User" },
              roles: {
                type: "array",
                items: { $ref: "#/components/schemas/RoleAssignment" },
              },
            },
          }),
        },
        401: unauthorized,
        403: accountDisabled,
      },
    },
  },
  "/auth/change-password": {
    post: {
      tags: ["Auth"],
      summary: "Change password",
      description:
        "Revokes every session of the user, including this one, and clears the cookie: log in again with the new password. New password: 8+ characters with a lowercase and uppercase letter, a number and a special character.",
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: json(
          {
            type: "object",
            required: ["currentPassword", "newPassword"],
            properties: {
              currentPassword: { type: "string" },
              newPassword: { type: "string" },
            },
          },
          { currentPassword: "Admin@123", newPassword: "N3w-Passw0rd!" },
        ),
      },
      responses: {
        200: message("Password changed. Please log in again."),
        400: errorResponse(
          "Validation failed or the current password is wrong. Codes: VALIDATION_ERROR, AUTH_INVALID_CURRENT_PASSWORD",
          "AUTH_INVALID_CURRENT_PASSWORD",
          "Current password is incorrect",
          { currentPassword: "Current password is incorrect" },
        ),
        401: unauthorized,
        403: accountDisabled,
      },
    },
  },
};
