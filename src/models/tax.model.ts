import { type InferSchemaType, Schema, model } from "mongoose";

const taxSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    code: { type: String, required: true, trim: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    rate: { type: Number, required: true, min: 0, max: 100, immutable: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

taxSchema.index({ companyId: 1, code: 1 }, { unique: true });

export type Tax = InferSchemaType<typeof taxSchema>;

export const TaxModel = model("Tax", taxSchema);
