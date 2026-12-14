import { z } from "zod";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from "../models/auditLog.model.ts";
import {
  csvOf,
  dateOnlySchema,
  objectIdSchema,
  paginationSchema,
  text,
} from "./common.validator.ts";

const filters = {
  action: csvOf(
    z.enum(AUDIT_ACTIONS, {
      error: `Action must be one of: ${AUDIT_ACTIONS.join(", ")}`,
    }),
  ).optional(),
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
  entityId: objectIdSchema("entity").optional(),
  userId: objectIdSchema("user").optional(),
  companyId: objectIdSchema("company").optional(),
  branchId: objectIdSchema("branch").optional(),
  dateFrom: dateOnlySchema.optional(),
  dateTo: dateOnlySchema.optional(),
  search: text(100).optional(),
};

const datesInOrder = (q: {
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
}) =>
  !q.dateFrom || !q.dateTo || q.dateFrom <= q.dateTo;

const dateRule = {
  path: ["dateTo"],
  message: "To date must be on or after the from date",
};

export const listAuditLogsQuerySchema = paginationSchema
  .extend(filters)
  .refine(datesInOrder, dateRule);

export const exportAuditLogsQuerySchema = z
  .object(filters)
  .refine(datesInOrder, dateRule);

export type AuditFilters = z.infer<typeof exportAuditLogsQuerySchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
