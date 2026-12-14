import { type InferSchemaType, Schema, model } from "mongoose";

export const AUDIT_ACTIONS = [
  "voucher.create",
  "voucher.update",
  "voucher.post",
  "voucher.cancel",
  "voucher.delete",
  "auth.login",
  "auth.login_failed",
  "auth.logout",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITY_TYPES = ["voucher", "user"] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

const objectId = { type: Schema.Types.ObjectId, default: null };

const changeSchema = new Schema(
  {
    path: { type: String, required: true },
    from: { type: Schema.Types.Mixed, default: null },
    to: { type: Schema.Types.Mixed, default: null },
  },
  { _id: false },
);

const auditLogSchema = new Schema(
  {
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    companyId: { ...objectId, ref: "Company" },
    branchId: { ...objectId, ref: "Branch" },
    userId: { ...objectId, ref: "User" },
    email: { type: String, default: "" },
    entityType: { type: String, enum: AUDIT_ENTITY_TYPES, required: true },
    entityId: { type: Schema.Types.ObjectId, default: null },
    entityLabel: { type: String, default: "" },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    changes: { type: [changeSchema], default: [] },
    note: { type: String, default: "" },
    ipAddress: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    minimize: false,
  },
);

const appendOnly = () => {
  throw new Error("Audit log entries can't be changed or deleted");
};

auditLogSchema.pre(
  [
    "updateOne",
    "updateMany",
    "findOneAndUpdate",
    "replaceOne",
    "findOneAndReplace",
    "deleteOne",
    "deleteMany",
    "findOneAndDelete",
  ],
  appendOnly,
);
auditLogSchema.pre("deleteOne", { document: true, query: false }, appendOnly);
auditLogSchema.pre("updateOne", { document: true, query: false }, appendOnly);
auditLogSchema.pre("bulkWrite", appendOnly);
auditLogSchema.pre("save", function () {
  if (!this.isNew) appendOnly();
});

auditLogSchema.index({ entityId: 1, createdAt: 1 });
auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ branchId: 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

export type AuditLog = InferSchemaType<typeof auditLogSchema>;

export const AuditLogModel = model("AuditLog", auditLogSchema);
