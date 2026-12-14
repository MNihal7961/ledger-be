import { type InferSchemaType, Schema, model } from "mongoose";

const itemSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    code: { type: String, required: true, trim: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    unit: { type: String, trim: true, maxlength: 20, default: "pcs" },
    // Minor units.
    price: { type: Number, required: true, min: 0 },
    taxId: { type: Schema.Types.ObjectId, ref: "Tax", required: true },
    description: { type: String, trim: true, maxlength: 300, default: "" },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

itemSchema.index({ companyId: 1, code: 1 }, { unique: true });
itemSchema.index({ companyId: 1, name: 1 });
itemSchema.index({ taxId: 1 });

export type Item = InferSchemaType<typeof itemSchema>;

export const ItemModel = model("Item", itemSchema);
