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
