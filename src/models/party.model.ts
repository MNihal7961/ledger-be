import { type InferSchemaType, Schema, model } from "mongoose";

export const PARTY_TYPES = ["customer", "supplier"] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

// Parties are sub-ledgers of the Customers / Suppliers control accounts: their ledger rows
// post to that account with this party's id.
const partySchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      immutable: true,
    },
    type: { type: String, enum: PARTY_TYPES, required: true, immutable: true },
    code: { type: String, required: true, trim: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: "",
    },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    address: { type: String, trim: true, maxlength: 300, default: "" },
    trn: { type: String, trim: true, maxlength: 30, default: "" },
    currency: { type: String, uppercase: true, minlength: 3, maxlength: 3 },
    // Minor units; null = no limit.
    creditLimit: { type: Number, min: 0, default: null },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

partySchema.index({ companyId: 1, code: 1 }, { unique: true });
partySchema.index({ companyId: 1, type: 1, name: 1 });

export type Party = InferSchemaType<typeof partySchema>;

export const PartyModel = model("Party", partySchema);
