# CLAUDE.md: rules for AI tools working on ledger-be

This is the API of a Mini Accounting & Voucher System: companies with branches record sales,
purchases, receipts, payments, journals, credit and debit notes. Every posted voucher writes
double-entry ledger rows. Read this before changing anything.

## Stack

- Node 22.18+ running `.ts` directly (type stripping): no `enum`, no `namespace`, no
  parameter properties. Relative imports keep the `.ts` extension.
- Express 5, Mongoose 9 on a MongoDB **replica set** (transactions are required).
- Zod 4 for every input. JWT access token (15 min) + refresh token in an httpOnly cookie,
  bcrypt passwords.
- Tests: `node:test` + the real app on a random port + `mongodb-memory-server` replica set.
  No Jest, no supertest.

## Folder structure and request flow

```
src/routes/       URL → middleware → controller. Every route has authenticate + requirePermission
src/middlewares/  auth, branch context, permissions, CSRF, errors
src/controllers/  parse input with Zod, call one service, send the response. No database access
src/services/     all business logic and queries. Never touch req / res
src/models/       Mongoose schemas and indexes
src/validators/   Zod schemas, .strict() on every request body
src/docs/         OpenAPI spec, one file per module: update it with every route change
tests/            unit/ (pure functions) and integration/ (the API against an in-memory MongoDB)
```

`routes → middleware → controllers → services → models`. Business logic only in services.

## Money rules

- Money is stored and calculated as **integer fils** (1.00 AED = 100). Rates are integer
  micros (`RATE_SCALE = 1_000_000`). Quantities are thousandths, percentages hundredths.
- Line maths uses **BigInt** with half-up rounding (`posting.service.ts`):
  amount = qty × rate, discount = amount × % ÷ 100, net = amount − discount,
  VAT = net × % ÷ 100, total = net + VAT. Round **each line** to 2 decimals, then add the
  rounded lines. Any round-off is posted to the Round Off account.
- The API sends and receives amounts as strings like `"1566.83"`. Parse with `parseAmount`,
  format with `formatAmount`.
- **Never** add, multiply or divide money as JavaScript floats. Never `parseFloat` an amount.
- The worked example must always give 1,492.22 net, 74.61 VAT, 1,566.83 total
  (`tests/integration/workedExample.test.ts`).

## Branch and company rules

- Masters (accounts, parties, items, taxes, financial years) are **company-wide**.
  Vouchers, ledger rows and counters are **branch-wide**.
- The branch comes from the `X-Branch-Id` header, checked by `requireBranchContext`
  against the user's roles. The company comes from that branch. **Never** read `companyId`
  or `branchId` from a request body or query; the Zod schemas reject them.
- Every voucher or ledger query filters by `ctx.branchId` (or `ctx.companyId` for
  company-wide reports, Admin only). A voucher from another branch is a 404, not a 403.

## Numbering rules

- Format `DXB-SI-2026-00001`: branch, type, financial year, 5-digit sequence.
- One counter per company + branch + type + financial year (`vouchercounters`).
- `ensureCounter` runs **before** the transaction; `takeNextNumber` runs **inside** the
  voucher's transaction, so a failed save rolls the number back. No gaps, no duplicates.
- Preview (`/vouchers/next-number`, `/vouchers/preview`) only reads; it never takes a number.
- Drafts have no number until they are posted. Edit keeps the number. Cancel keeps it used.
- The client can never send or change a number (`.strict()` schemas).

## Posting, edit and cancel

- Every posted voucher balances: total debit = total credit and total > 0, or nothing is saved
  (`400 VOUCHER_NOT_BALANCED`).
- Saving a voucher, its ledger rows, allocations, the counter and the audit row happen in
  **one** `mongoose.connection.transaction()`.
- Edit replaces the old ledger rows in the same transaction (`replaceLedgerRows`), keeps the
  number, needs the current `version` and bumps it by 1. Stale version → 409.
- Cancel adds reversing rows (`isReversal: true`), keeps the number, and needs a reason.
  An invoice with a linked receipt can't be cancelled until the receipt is unlinked.
- Delete works on drafts only. Nothing dated on or before the lock date can be posted or edited.

## Permissions and audit

- Permissions are `module.action` keys stored in the database (`config/permissions.ts` is the
  catalogue; `npm run seed` syncs it). Roles are per branch: a user can be an Accountant in
  DXB and a Viewer in AUH.
- Every voucher create / edit / post / cancel / delete, login and failed login writes an
  audit row with who, when, branch, IP, and the record before and after.
- Audit rows are append-only: the model throws on any update or delete. No route edits them.

## Errors

Always throw `new ApiError(status, CODE, message, fields?)`. Every error response is
`{ "error": { "code", "message", "fields" } }`. Use the right status: 400 validation,
401 not signed in, 403 no permission, 404 not found (or other branch), 409 conflict.

## Before you finish a change

```bash
npm run typecheck
npm test            # unit + integration, in-memory MongoDB, never the real database
```

Add or update a test in `tests/integration/` for anything that touches numbering, posting,
balances, edit / cancel, branch isolation, permissions or the audit trail, and write it
**before** the code.

## Never

- Never use floats for money, or `toFixed` to round money.
- Never take a voucher number outside a transaction, or in a preview.
- Never trust `companyId`, `branchId`, `number`, `status`, `createdBy` or totals from the client.
- Never update or delete ledger rows outside `replaceLedgerRows` / `reverseLedgerRows`.
- Never update or delete audit rows, and never add a route that does.
- Never skip `requirePermission` on a route, or check permissions only in the frontend.
- Never put business logic in controllers or routes.
- Never commit `.env`, secrets, real passwords or connection strings.
- Never point tests or scripts at the database in `.env` without being asked.
- Never weaken a test to make it pass; fix the code or ask.
