import type { OpenAPIV3 } from "openapi-types";
import { AUDIT_ACTIONS } from "../models/auditLog.model.ts";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const security = [{ bearerAuth: [] }];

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

const filters: OpenAPIV3.ParameterObject[] = [
  query(
    "action",
    { type: "string", example: "voucher.cancel,voucher.update" },
    `One or more of ${AUDIT_ACTIONS.join(", ")}, comma-separated`,
  ),
  query("entityType", { type: "string", enum: ["voucher", "user"] }),
  query(
    "entityId",
    { type: "string" },
    "e.g. a voucher id, including deleted drafts",
  ),
  query("userId", { type: "string" }, "Who did it"),
  query("companyId", { type: "string" }),
  query("branchId", { type: "string" }),
  query("dateFrom", { type: "string", format: "date" }, "UTC day, inclusive"),
  query("dateTo", { type: "string", format: "date" }, "UTC day, inclusive"),
  query(
    "search",
    { type: "string" },
    "Matches the voucher number, the email or the note (cancel reason, failure reason)",
  ),
];

const change: OpenAPIV3.SchemaObject = {
  type: "object",
  properties: {
    path: { type: "string", example: "lines.1.qty" },
    from: { nullable: true, example: 3 },
    to: { nullable: true, example: 4 },
  },
};

const logEntry = (withSnapshots: boolean): OpenAPIV3.SchemaObject => ({
  type: "object",
  properties: {
    id: { type: "string" },
    at: { type: "string", format: "date-time" },
    action: { type: "string", enum: [...AUDIT_ACTIONS] },
    user: {
      type: "object",
      nullable: true,
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        email: { type: "string" },
      },
    },
    email: {
      type: "string",
      nullable: true,
      description: "Login events: the email that was tried",
    },
    branch: {
      type: "object",
      nullable: true,
      properties: {
        id: { type: "string" },
        code: { type: "string" },
        name: { type: "string" },
      },
    },
    entity: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["voucher", "user"] },
        id: { type: "string", nullable: true },
        label: { type: "string", example: "DXB-SI-2026-00001" },
      },
    },
    note: { type: "string" },
    ipAddress: { type: "string", nullable: true },
    userAgent: { type: "string", nullable: true },
    changes: {
      type: "array",
      description:
        "Field-by-field differences between before and after (edits, posting, cancelling)",
      items: change,
    },
    ...(withSnapshots
      ? {
          before: {
            type: "object",
            nullable: true,
            description: "The voucher before the action (null on create)",
          },
          after: {
            type: "object",
            nullable: true,
            description: "The voucher after the action (null on delete)",
          },
        }
      : {}),
  },
});

const historyExample = {
  voucher: {
    id: "…",
    number: "DXB-SI-2026-00001",
    type: "SI",
    status: "posted",
  },
  history: [
    {
      id: "…",
      at: "2026-12-15T09:12:03.000Z",
      action: "voucher.post",
      user: {
        id: "…",
        name: "Demo Accountant",
        email: "accountant@ledger.com",
      },
      email: null,
      branch: { id: "…", code: "DXB", name: "Dubai" },
      entity: { type: "voucher", id: "…", label: "DXB-SI-2026-00001" },
      note: "Created and posted",
      ipAddress: "203.0.113.7",
      userAgent: "Mozilla/5.0 …",
      changes: [],
      before: null,
      after: { number: "DXB-SI-2026-00001", status: "posted", "…": "…" },
    },
    {
      id: "…",
      at: "2026-12-15T10:40:51.000Z",
      action: "voucher.update",
      user: {
        id: "…",
        name: "Demo Accountant",
        email: "accountant@ledger.com",
      },
      email: null,
      branch: { id: "…", code: "DXB", name: "Dubai" },
      entity: { type: "voucher", id: "…", label: "DXB-SI-2026-00001" },
      note: "",
      ipAddress: "203.0.113.7",
      userAgent: "Mozilla/5.0 …",
      changes: [
        { path: "lines.1.qty", from: 3, to: 4 },
        { path: "lines.1.total", from: "314.97", to: "419.96" },
        { path: "totals.total", from: "1566.83", to: "1671.82" },
      ],
      before: { "…": "…" },
      after: { "…": "…" },
    },
  ],
};

const forbidden = (permission: string) =>
  errorResponse(
    "Codes: AUTH_PERMISSION_DENIED",
    "AUTH_PERMISSION_DENIED",
    `You do not have the "${permission}" permission`,
  );

const badRequest = errorResponse(
  "Codes: VALIDATION_ERROR",
  "VALIDATION_ERROR",
  "Request validation failed",
  { dateTo: "To date must be on or after the from date" },
);

export const auditPaths: OpenAPIV3.PathsObject = {
  "/vouchers/{voucherId}/history": {
    get: {
      tags: ["Vouchers"],
      summary: "Voucher history (audit trail)",
      description:
        "Every create, edit, post and cancel of the voucher, oldest first: who, when, from which IP, what changed (old → new per field) and the full before / after. Needs voucher.view.",
      security,
      parameters: [
        {
          name: "X-Branch-Id",
          in: "header",
          required: true,
          schema: { type: "string" },
        },
        {
          name: "voucherId",
          in: "path",
          required: true,
          schema: { type: "string" },
        },
      ],
      responses: {
        200: {
          description: "OK",
          content: json(
            {
              type: "object",
              properties: {
                voucher: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    number: { type: "string", nullable: true },
                    type: { type: "string" },
                    status: { type: "string" },
                  },
                },
                history: { type: "array", items: logEntry(true) },
              },
            },
            historyExample,
          ),
        },
        401: unauthorized,
        403: forbidden("voucher.view"),
        404: errorResponse(
          "Not in this branch (a deleted draft's history is in /audit-logs?entityId=…)",
          "VOUCHER_NOT_FOUND",
          "Voucher not found",
        ),
      },
    },
  },
  "/audit-logs": {
    get: {
      tags: ["Audit"],
      summary: "Audit report",
      description:
        "All audit entries, newest first, with filters and server-side paging: voucher actions plus logins, failed logins and logouts. Entries can't be edited or deleted; there is no API for it. Needs audit.view (Admin).",
      security,
      parameters: [
        ...filters,
        query("page", { type: "integer", minimum: 1, default: 1 }),
        query("limit", {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 20,
        }),
      ],
      responses: {
        200: {
          description: "OK",
          content: json({
            type: "object",
            properties: {
              logs: { type: "array", items: logEntry(false) },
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
        400: badRequest,
        401: unauthorized,
        403: forbidden("audit.view"),
      },
    },
  },
  "/audit-logs/export": {
    get: {
      tags: ["Audit"],
      summary: "Export the audit report as CSV",
      description:
        "Same filters as the report, newest first, up to 10,000 rows. UTF-8 with BOM so Excel opens it correctly. Needs audit.view.",
      security,
      parameters: filters,
      responses: {
        200: {
          description: "CSV file",
          content: {
            "text/csv": {
              schema: { type: "string" },
              example:
                "Time (UTC),Action,User,Email,Branch,Entity,Note,IP address,Changes\r\n2026-12-15T10:40:51.000Z,voucher.update,Demo Accountant,accountant@ledger.com,DXB,DXB-SI-2026-00001,,203.0.113.7,lines.1.qty: 3 → 4; totals.total: 1566.83 → 1671.82\r\n",
            },
          },
        },
        400: badRequest,
        401: unauthorized,
        403: forbidden("audit.view"),
      },
    },
  },
};
