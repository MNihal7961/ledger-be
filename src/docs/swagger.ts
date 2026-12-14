import type { OpenAPIV3 } from "openapi-types";
import { auditPaths } from "./audit.docs.ts";
import { authPaths, authSchemas } from "./auth.docs.ts";
import { companyPaths, companySchemas } from "./company.docs.ts";
import { ledgerPaths } from "./ledger.docs.ts";
import { masterPathsDocs, masterSchemas } from "./master.docs.ts";
import { periodPaths, periodSchemas } from "./period.docs.ts";
import { pingDocs } from "./ping.docs.ts";
import { reportPaths } from "./report.docs.ts";
import { voucherPaths, voucherSchemas } from "./voucher.docs.ts";
import { rolePaths, roleSchemas } from "./role.docs.ts";
import { userPaths, userSchemas } from "./user.docs.ts";

export const swaggerSpec: OpenAPIV3.Document = {
  openapi: "3.0.3",
  info: {
    title: "Ledger API",
    version: "1.0.0",
  },
  servers: [{ url: "/api" }],
  paths: {
    ...pingDocs,
    ...authPaths,
    ...rolePaths,
    ...companyPaths,
    ...userPaths,
    ...masterPathsDocs,
    ...periodPaths,
    ...voucherPaths,
    ...ledgerPaths,
    ...auditPaths,
    ...reportPaths,
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      refreshCookie: { type: "apiKey", in: "cookie", name: "refreshToken" },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "AUTH_INVALID_CREDENTIALS" },
              message: { type: "string", example: "Invalid email or password" },
              fields: {
                type: "object",
                additionalProperties: { type: "string" },
              },
            },
          },
        },
      },
      ...authSchemas,
      ...roleSchemas,
      ...companySchemas,
      ...userSchemas,
      ...masterSchemas,
      ...periodSchemas,
      ...voucherSchemas,
    },
  },
};
