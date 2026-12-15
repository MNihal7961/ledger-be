# Ledger: Mini Accounting & Voucher System (API)

A company with several branches records sales, purchases, receipts, payments, journals,
credit notes and debit notes. Every posted voucher writes double-entry ledger rows, and the
app shows statements and reports. This repo is the Express + MongoDB API; the React app is
in [ledger-fe](https://github.com/MNihal7961/ledger-fe).

## Live links

| What                  | Link                                         |
| --------------------- | -------------------------------------------- |
| App (React, Vercel)   | https://ledger-fe-delta.vercel.app           |
| API (Express, Render) | https://ledger-be-p9dj.onrender.com/api/ping |
| Swagger               | https://ledger-be-p9dj.onrender.com/api-docs |
| Frontend repo         | https://github.com/MNihal7961/ledger-fe      |

> The API runs on Render's free plan, which sleeps when idle: **the first request after a
> quiet spell can take 30–60 seconds**. After that it is quick.

## Test logins

The [login page](https://ledger-fe-delta.vercel.app/login) lists the demo logins with their
password in red and a copy button, so you can sign in as each role from there.

| Role       | Email                   | Branch roles                                                               |
| ---------- | ----------------------- | -------------------------------------------------------------------------- |
| Accountant | `accountant@ledger.com` | **Accountant in Dubai, Viewer in Abu Dhabi** (a different role per branch) |
| Clerk      | `clerk@ledger.com`      | Clerk in both branches (drafts only)                                       |
| Viewer     | `viewer@ledger.com`     | Viewer in both branches (read-only)                                        |
| Admin      | `admin@ledger.com`      | Admin in every branch, plus the all-branches view                          |

The demo company "Al Hadeed Steel Trading LLC" has two branches, Dubai (DXB) and Abu Dhabi
(AUH), with a year of steel-trading vouchers.

## Run it locally

Needs Node 22.18+ and a MongoDB **replica set** (transactions are used), for example a free
Atlas cluster.

```bash
git clone https://github.com/MNihal7961/ledger-be.git && cd ledger-be
npm install
cp .env.example .env   # set MONG_DB_URI, JWT_ACCESS_SECRET, SEED_ADMIN_* and SEED_DEMO_PASSWORD
npm run seed           # permissions, roles, Admin, demo company, branches, masters, test users
npm run dev            # http://localhost:4000/api/ping, Swagger at /api-docs
```

Tests need nothing but `npm test`: they start their own in-memory MongoDB.

## Files for reviewers

| File                                                   | What it is                                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| [PLAN.md](PLAN.md)                                     | My plan, written after auth and before everything else, with an appendix of what I built        |
| [PROMPTS.md](PROMPTS.md)                               | The main prompts, in order, each with why it was asked                                          |
| [CLAUDE.md](CLAUDE.md)                                 | Rules file for the AI tool: stack, structure, money, branch and numbering rules, a "never" list |
| [AI-REVIEW.md](AI-REVIEW.md)                           | Mistakes the AI made that were caught, how they were fixed, and the test that guards each       |
| [postman/](postman/ledger-api.postman_collection.json) | Postman collection (71 requests), generated from the OpenAPI spec                               |
| [docs/](docs/)                                         | One page per module (see the list at the end)                                                   |

## How a voucher is saved

```
 open form ──► GET /api/vouchers/next-number?type=SI&date=…
                 reads the counter, shows "DXB-SI-2026-00008" (a preview: nothing is used)
     │
     ├── user closes the form ──► nothing happened, no number used
     │
     ▼
 POST /api/vouchers/preview ──► totals, ledger rows, credit limit (no number, nothing saved)
     │
     ▼
 save ──► Zod validation (.strict(): no number, companyId or branchId accepted)
     │    build lines and totals in integer fils, check total debit = total credit
     │    ensureCounter()                         (outside the transaction, idempotent)
     ▼
 ┌──────────────────── one MongoDB transaction ─────────────────────┐
 │ assertDateOpen()      financial year and lock date                 │
 │ credit limit          sales invoices only                          │
 │ takeNextNumber()      $inc on the counter → DXB-SI-2026-00008      │
 │ insert voucher        with the number                              │
 │ apply allocations     receipt / payment against invoices           │
 │ insert ledger rows                                                 │
 │ insert audit row      who, when, branch, IP, before / after        │
 └──────────────── commit ──────────────────────────────────────────┘
     │                                   │
     ▼ success                           ▼ any step fails
 voucher + ledger + audit saved      the transaction aborts and the $inc rolls back
 with DXB-SI-2026-00008              with everything else: no voucher, no ledger rows,
                                     and 00008 is still the next number (no gap)
```

- 20 saves at once: they all `$inc` the same counter document inside their transactions.
  MongoDB lets one write at a time; the others hit a write conflict and Mongoose retries them,
  so each gets its own number, with no duplicates and no gaps.
- Drafts have no number. A draft takes the next number when it is posted.
- Edit keeps the number. Cancel keeps the number used (the voucher stays in the list).
- More detail: [docs/voucher-numbering.md](docs/voucher-numbering.md).

## Posting rules

| Voucher               | Debit                                 | Credit                                  |
| --------------------- | ------------------------------------- | --------------------------------------- |
| Sales Invoice (SI)    | Customers (total)                     | Sales (net), VAT Output (VAT)           |
| Purchase Invoice (PI) | Purchases (net), VAT Input (VAT)      | Suppliers (total)                       |
| Receipt (RV)          | Cash / Bank                           | Customers                               |
| Payment (PV)          | Suppliers                             | Cash / Bank                             |
| Journal (JV)          | the rows entered                      | the rows entered (must balance)         |
| **Credit Note (CN)**  | Sales Returns (net), VAT Output (VAT) | Customers (total)                       |
| **Debit Note (DN)**   | Suppliers (total)                     | Purchase Returns (net), VAT Input (VAT) |

**Credit Note** (goods returned by a customer, or a price reduced): it reverses a sales
invoice. Sales Returns is debited instead of Sales, so returns show separately on the P&L;
the VAT charged is given back by debiting VAT Output; the customer owes less by the total.

**Debit Note** (goods we return to a supplier): it reverses a purchase invoice. Purchase
Returns is credited instead of Purchases; the VAT we claimed is reversed by crediting VAT
Input; we owe the supplier less by the total.

Line maths, for every item voucher: amount = qty × rate, discount = amount × % ÷ 100,
net = amount − discount, VAT = net × % ÷ 100, total = net + VAT. Each line is rounded to 2
decimals half-up, then the rounded lines are added; a round-off goes to the Round Off
account. All of it is integer fils with BigInt, never floats. The brief's worked example gives
exactly 1,492.22 / 74.61 / 1,566.83, and 566.83 Dr after a 1,000.00 receipt.

## Tests

```bash
npm test          # 62 tests: unit + API tests against an in-memory MongoDB replica set
npm run typecheck
```

The API tests start the real Express app on a random port, with a throwaway MongoDB replica
set from `mongodb-memory-server`, seeded with the demo company. They refuse to run against
any database that is not local.

| Required test                                                   | File                                                                                                                                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. 20 parallel saves give unique, continuous numbers            | [numbering.test.ts](tests/integration/numbering.test.ts): 20 parallel saves; 20 saves where half fail **after** taking a number; preview, drafts, delete and edit never use one |
| 2. Debit = credit for every voucher; the trial balance balances | [ledgerBalance.test.ts](tests/integration/ledgerBalance.test.ts): all 7 types, an unbalanced journal saves nothing, branch and company trial balance, after edits and cancels   |
| 3. The worked example gives the exact numbers                   | [workedExample.test.ts](tests/integration/workedExample.test.ts)                                                                                                                |
| 4. Edit doesn't double ledger rows; cancel reverses them        | [editCancel.test.ts](tests/integration/editCancel.test.ts): plus version check, lock date, reason, linked receipt, delete drafts only                                           |
| 5. Branch A can't read Branch B; masters are shared             | [branchIsolation.test.ts](tests/integration/branchIsolation.test.ts)                                                                                                            |
| 6. Each role on 3 routes, a different role per branch           | [roles.test.ts](tests/integration/roles.test.ts): Admin, Accountant (DXB) vs Viewer (AUH), Clerk, Viewer, and a permission ticked in the database                               |
| 7. An audit row with before and after; no API can change it     | [audit.test.ts](tests/integration/audit.test.ts): routes and the model itself                                                                                                   |
| 8. Statement: opening + rows = closing                          | [statement.test.ts](tests/integration/statement.test.ts): with a from date, a short page, and account statements                                                                |
| Extra: error responses                                          | [errors.test.ts](tests/integration/errors.test.ts): malformed JSON is a 400 and never logs the password, validation errors name the fields, 401, missing branch, unknown route  |

The tests were checked by breaking the code on purpose: taking the number outside the
transaction, adding ledger rows on edit instead of replacing them, reading a voucher without
the branch filter, giving Clerk the edit permission, and letting a branch-only admin change
roles each make the matching test fail.

The required API tests were written **after** the features they cover, not before; see
[AI-REVIEW.md](AI-REVIEW.md) for how that was handled. The frontend has its own unit tests
(156) for the money maths, the voucher form and list logic.

## Design decisions

- **Money as integer fils.** Amounts are stored as integers (1.00 = 100) and line maths uses
  BigInt with half-up rounding. The API sends amounts as strings (`"1566.83"`) so JSON never
  turns them into floats.
- **The number is taken inside the voucher's transaction.** A failed save rolls the counter
  back with everything else, which is what makes "no gaps" hold. The counter document is
  created before the transaction, because a duplicate-key error on an upsert isn't retried
  but a write conflict is.
- **Drafts have no number** until they are posted, so abandoned drafts never leave holes.
- **Edit replaces, cancel reverses.** Editing a posted voucher deletes and rewrites its ledger
  rows in one transaction and bumps `version` (an edit with an old version gets 409). Cancel
  keeps the original rows and adds reversing rows, so the history stays visible in the
  ledger.
- **Branch from the server.** The client says which branch it is working in with an
  `X-Branch-Id` header; the server checks the user has a role there and derives the company
  from the branch. Bodies with `companyId` or `branchId` are rejected. A voucher from another
  branch answers 404, so its existence isn't leaked.
- **Permissions in the database, roles per branch.** A permission is `module.action`; roles
  hold permission lists that Admin edits from a tick grid; `UserBranchRole` gives a user a
  role per branch (or a company-wide one). Every route checks with `requirePermission`; the
  menu and buttons use the same keys.
- **Append-only audit.** Before and after snapshots plus a field-by-field change list are
  written in the same transaction as the change. Mongoose hooks throw on every kind of update
  or delete of an audit row, and no route edits them.
- **Reports from the ledger.** Statements and reports are MongoDB aggregations over ledger
  rows, so totals cover the whole period, not just the visible page.
- **Auth.** A 15-minute access token kept in memory by the frontend, and a rotating refresh
  token in an httpOnly cookie, with reuse detection and an Origin check on the cookie routes.
- **No build step in development.** Node runs the `.ts` files directly; `npm run build` only
  compiles for production.

## Indexes

| Collection                              | Index                                                               | Why                                                                   |
| --------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `vouchercounters`                       | unique `companyId, branchId, type, financialYearId`                 | one counter per branch, type and year; the `$inc` finds it directly   |
| `vouchers`                              | unique number per branch (drafts excluded)                          | no duplicate numbers, even if a bug tried                             |
| `vouchers`                              | `branchId, date, _id` and `branchId, type, status, date`            | the voucher console's default sort and its filters                    |
| `vouchers`                              | `allocations.invoiceId`                                             | find the receipts linked to an invoice (cancel check, payment status) |
| `ledgerentries`                         | `voucherId`                                                         | replace or reverse a voucher's rows                                   |
| `ledgerentries`                         | `branchId, accountId, date, _id` and `branchId, partyId, date, _id` | account and party statements with running balances, in order          |
| `ledgerentries`                         | `companyId, accountId, date` and `companyId, date, voucherNumber`   | all-branches reports and the day book                                 |
| `auditlogs`                             | `entityId, createdAt` and `action / userId / branchId, createdAt`   | a voucher's History tab and the audit report filters                  |
| `parties`, `items`, `accounts`, `taxes` | unique `companyId, code`                                            | codes are unique within a company                                     |
| `userbranchroles`                       | `userId, companyId, branchId` (unique)                              | one role per user per branch, read on every request                   |
| `refreshsessions`                       | TTL on `expiresAt`                                                  | expired sessions delete themselves                                    |

Reads use `.lean()` and `.select()` where only some fields are needed.

## Deployment

1. **Database: MongoDB Atlas, free M0 cluster.** Atlas clusters are replica sets, so
   transactions work. Add a database user, and allow Render to connect under Network Access
   (Render's free plan has no fixed outbound IP).
2. **API: Render, free web service** from this repo.
   - Build command `npm install && npm run build` (`.npmrc` installs dev dependencies, which
     the TypeScript build needs); start command `npm start`.
   - Environment variables, set in Render's dashboard (never in git): `NODE_ENV=production`,
     `MONG_DB_URI`, `JWT_ACCESS_SECRET`, `CORS_ORIGINS=https://ledger-fe-delta.vercel.app`,
     `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true` (the app and API are on different
     sites, so the refresh cookie must be cross-site), `TRUST_PROXY=1` (so audit rows get the
     real client IP).
   - Seeded once with `npm run seed` against the Atlas database, with the `SEED_*` variables.
3. **App: Vercel** from the ledger-fe repo, framework preset Vite, with
   `VITE_API_BASE_URL=https://ledger-be-p9dj.onrender.com/api`. `vercel.json` rewrites every
   path to `index.html` so deep links work.

Problems met, in order:

- **Deep links 404ed on Vercel** (for example `/login` after a refresh): fixed with the
  `vercel.json` rewrite.
- **CORS:** the API refused the app until `CORS_ORIGINS` held the Vercel URL.
- **Sessions didn't survive a reload:** the refresh cookie was `SameSite=Strict`, which a
  browser won't send cross-site; fixed with `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true`.
- **The Render build failed** with `TS2688: Cannot find type definition file for 'node'`:
  Render skipped devDependencies, so `tsc` had no `@types/node`; fixed with
  `.npmrc` → `include=dev`. `PORT` is left unset, since Render provides it.
- **The dashboard was slow:** each request makes several trips to the database one after
  another, and the API and the database run in different regions.

## What's missing, and what I'd do next

- The branch switcher sits at the top of the sidebar, with the company, branch, role and a
  read-only badge, rather than in the top bar.
- Export is CSV (it opens in Excel), not `.xlsx`.
- The voucher form has no keyboard shortcuts (Enter = next field, Insert = new line,
  Ctrl+S = save) and amount fields don't add thousand separators while typing. Esc closes the
  form (with "Discard changes?") and Ctrl/Cmd+K opens the command palette.
- No Docker Compose file, and no ESLint / Prettier setup in this repo (the frontend has both).
- The required API tests were written after the code, not before.
- With two more days: move the API to the same region as the database, cut the number of
  sequential queries per request (cache permission lookups), add end-to-end browser tests,
  and add Docker Compose with a local replica set.

## Scripts

| Script              | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `npm run dev`       | Run from `src/`, restart on file changes                            |
| `npm run build`     | Compile `src/` to `dist/`                                           |
| `npm start`         | Run the compiled build                                              |
| `npm run typecheck` | Type-check `src/` and `tests/`                                      |
| `npm run seed`      | Seed permissions, roles, Admin, demo company and users (idempotent) |
| `npm test`          | Run all tests against an in-memory MongoDB                          |

## Environment variables

| Name                     | Required | Default                 |
| ------------------------ | -------- | ----------------------- |
| `MONG_DB_URI`            | yes      |                         |
| `JWT_ACCESS_SECRET`      | yes      | (32+ characters)        |
| `PORT`                   | no       | `4000`                  |
| `NODE_ENV`               | no       | `development`           |
| `JWT_ACCESS_EXPIRES_IN`  | no       | `15m`                   |
| `JWT_REFRESH_EXPIRES_IN` | no       | `7d`                    |
| `BCRYPT_SALT_ROUNDS`     | no       | `12`                    |
| `CORS_ORIGINS`           | no       | `http://localhost:5173` |
| `COOKIE_SECURE`          | no       | `true` in production    |
| `COOKIE_SAME_SITE`       | no       | `strict`                |
| `COOKIE_DOMAIN`          | no       |                         |
| `TRUST_PROXY`            | no       | `false` (`1` on Render) |
| `SEED_ADMIN_NAME`        | seed     | `Administrator`         |
| `SEED_ADMIN_EMAIL`       | seed     |                         |
| `SEED_ADMIN_PASSWORD`    | seed     |                         |
| `SEED_DEMO_PASSWORD`     | seed     | unset: no demo users    |

See [docs/authentication.md](docs/authentication.md#environment-variables) for what each auth setting does.

## Project structure

```
src/
├── config/        # env variables, MongoDB connection, permission catalogue, voucher types
├── controllers/   # read the request, call a service, send the response
├── docs/          # OpenAPI (Swagger) spec, one file per module
├── middlewares/   # auth, branch context, permissions, CSRF, request logger, 404 and errors
├── models/        # Mongoose schemas and indexes
├── routes/        # URL → controller mapping; index.ts mounts each module under /api
├── scripts/       # one-off scripts (seed)
├── services/      # business logic and database access
├── types/         # shared TypeScript types
├── utils/         # logger, ApiError, money, dates, tokens, passwords, cookies
├── validators/    # Zod request schemas
├── app.ts         # Express app: middleware, routes, docs, error handling
└── server.ts      # entry point: connect to MongoDB, then start listening
tests/
├── unit/          # pure functions
└── integration/   # the API against an in-memory MongoDB replica set
```

A request flows `routes → middleware → controllers → services → models`. Controllers don't
talk to the database, and services don't touch `req`/`res`.

### Adding a module

For a module named `account`:

1. `models/account.model.ts`: Mongoose schema and model
2. `validators/account.validator.ts`: Zod schemas for request bodies
3. `services/account.service.ts`: logic and queries; throw `new ApiError(404, 'ACCOUNT_NOT_FOUND', 'Account not found')` for client errors
4. `controllers/account.controller.ts`: parse input with the Zod schema, call the service
5. `routes/account.routes.ts`: protect each route with `authenticate` and `requirePermission('module.action')`, then mount it in `routes/index.ts`
6. `docs/account.docs.ts`: then spread it into `paths` in `docs/swagger.ts`

New permissions go in `config/permissions.ts`; run `npm run seed` to add them to the database.

Relative imports keep the `.ts` extension (`'./app.ts'`); the build rewrites them to `.js`.

## Errors

Every error response has the same shape:

```json
{
  "error": {
    "code": "AUTH_INVALID_CREDENTIALS",
    "message": "Invalid email or password",
    "fields": {}
  }
}
```

`fields` maps request fields to messages for validation errors. Unexpected errors return
`500 INTERNAL_SERVER_ERROR` without internal details and are logged with their stack trace.

## Logs

Every request is logged to the console and to `logs/combined.log`; errors also go to
`logs/error.log`. In production (`NODE_ENV=production`) console output is JSON.

## Module guides

- Authentication: [docs/authentication.md](docs/authentication.md)
- Companies, branches and branch context: [docs/companies-and-branches.md](docs/companies-and-branches.md)
- Accounting masters (accounts, taxes, parties, items, money format): [docs/masters.md](docs/masters.md)
- Financial years and the lock date: [docs/financial-years.md](docs/financial-years.md)
- Voucher numbering and its flow diagram: [docs/voucher-numbering.md](docs/voucher-numbering.md)
- Creating and posting vouchers, posting rules and money maths: [docs/vouchers.md](docs/vouchers.md)
- Account and party ledgers, opening / running / closing balances: [docs/ledgers.md](docs/ledgers.md)
- Voucher console: list, edit, cancel, delete, receipt ↔ invoice links: [docs/voucher-console.md](docs/voucher-console.md)
- Audit trail, voucher history and the audit report: [docs/audit.md](docs/audit.md)
- Reports (Trial Balance, P&L, Balance Sheet, Day Book, ageing, VAT, CSV export): [docs/reports.md](docs/reports.md)
- Multi-currency parties, maker–checker approval, voucher PDF: [docs/advanced-features.md](docs/advanced-features.md)
