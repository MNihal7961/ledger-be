export const PERMISSIONS = {
  "voucher.view": "View vouchers",
  "voucher.create": "Create vouchers and edit drafts",
  "voucher.edit": "Edit posted vouchers",
  "voucher.post": "Post vouchers to the ledger",
  "voucher.cancel": "Cancel posted vouchers",
  "voucher.delete": "Delete draft vouchers",
  "report.view": "View reports",
  "user.view": "View users",
  "user.manage": "Create and update users and their branch roles",
  "permission.manage": "Manage roles and their permissions",
  "company.manage": "Create and update companies and branches",
  "master.view": "View accounts, parties, items and taxes",
  "master.manage": "Create and update accounts, parties, items and taxes",
  "period.view": "View financial years and the lock date",
  "period.manage": "Manage financial years and the lock date",
  "audit.view": "View the audit log of all companies and branches",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

export const ROLES = {
  ADMIN: "Admin",
  ACCOUNTANT: "Accountant",
  CLERK: "Clerk",
  VIEWER: "Viewer",
} as const;

export type RoleName = (typeof ROLES)[keyof typeof ROLES];

export const DEFAULT_ROLES: Record<
  RoleName,
  { description: string; permissions: readonly PermissionKey[] }
> = {
  Admin: {
    description: "Full access, including user and permission management",
    permissions: PERMISSION_KEYS,
  },
  Accountant: {
    description:
      "Creates, posts, edits, cancels and deletes vouchers; views reports",
    permissions: [
      "voucher.view",
      "voucher.create",
      "voucher.edit",
      "voucher.post",
      "voucher.cancel",
      "voucher.delete",
      "report.view",
      "master.view",
      "master.manage",
      "period.view",
    ],
  },
  Clerk: {
    description: "Creates draft vouchers",
    permissions: [
      "voucher.view",
      "voucher.create",
      "master.view",
      "period.view",
    ],
  },
  Viewer: {
    description: "Read-only access to vouchers and reports",
    permissions: ["voucher.view", "report.view", "master.view", "period.view"],
  },
};
