export const VOUCHER_TYPES = {
  SI: "Sales Invoice",
  PI: "Purchase Invoice",
  RV: "Receipt",
  PV: "Payment",
  JV: "Journal",
  CN: "Credit Note",
  DN: "Debit Note",
} as const;

export type VoucherType = keyof typeof VOUCHER_TYPES;

export const VOUCHER_TYPE_CODES = Object.keys(VOUCHER_TYPES) as VoucherType[];

export const ITEM_VOUCHER_TYPES = ["SI", "PI", "CN", "DN"] as const;
export type ItemVoucherType = (typeof ITEM_VOUCHER_TYPES)[number];

export const PAYMENT_VOUCHER_TYPES = ["RV", "PV"] as const;
export type PaymentVoucherType = (typeof PAYMENT_VOUCHER_TYPES)[number];

// Which kind of party each voucher type is for (Journal has none).
export const PARTY_TYPE_FOR = {
  SI: "customer",
  CN: "customer",
  RV: "customer",
  PI: "supplier",
  DN: "supplier",
  PV: "supplier",
} as const;
