import { type InferSchemaType, Schema, model } from "mongoose";

const roleSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 50,
    },
    description: { type: String, trim: true, default: "" },
    permissions: [{ type: Schema.Types.ObjectId, ref: "Permission" }],
    isSystem: { type: Boolean, default: false, required: true },
  },
  { timestamps: true },
);

export type Role = InferSchemaType<typeof roleSchema>;

export const RoleModel = model("Role", roleSchema);
