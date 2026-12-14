import { type InferSchemaType, Schema, model } from "mongoose";

// A user's role in one branch. companyId and branchId reference the Phase 3 Company and
// Branch models. Both null = global assignment that applies in every branch (e.g. the
// seeded Admin). A user has at most one role per scope.
const userBranchRoleSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    companyId: { type: Schema.Types.ObjectId, ref: "Company", default: null },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", default: null },
    roleId: { type: Schema.Types.ObjectId, ref: "Role", required: true },
    isActive: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

userBranchRoleSchema.index(
  { userId: 1, companyId: 1, branchId: 1 },
  { unique: true },
);
userBranchRoleSchema.index({ companyId: 1, branchId: 1, isActive: 1 });
userBranchRoleSchema.index({ roleId: 1 });

userBranchRoleSchema.pre("validate", function () {
  if ((this.companyId == null) !== (this.branchId == null)) {
    this.invalidate(
      "branchId",
      "companyId and branchId must both be set, or both be empty for a global role",
    );
  }
});

export type UserBranchRole = InferSchemaType<typeof userBranchRoleSchema>;

export const UserBranchRoleModel = model(
  "UserBranchRole",
  userBranchRoleSchema,
);
