import { type InferSchemaType, Schema, model } from "mongoose";

const segment = /^[a-z][a-z0-9_]*$/;

const permissionSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    module: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: segment,
    },
    action: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: segment,
    },
    description: { type: String, trim: true, default: "" },
  },
  { timestamps: true },
);

permissionSchema.index({ module: 1, action: 1 }, { unique: true });

permissionSchema.pre("validate", function () {
  this.key = `${this.module}.${this.action}`;
});

export type Permission = InferSchemaType<typeof permissionSchema>;

export const PermissionModel = model("Permission", permissionSchema);
