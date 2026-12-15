# Ledger: development plan

> Written 14 Dec 2026 at 15:36 IST, by me, outside the AI tool. At that point the skeleton
> (Express, Mongo connection, logging, Swagger) and auth (built from my 13:38 prompt,
> committed at 15:49) already existed. Phase 3 onward was built after this, in this order. At
> submission I tidied the wording and formatting; the phases, their order and what's in each
> are the same. The appendix at the bottom was also added at submission.

## Goal

A mini accounting and voucher system: one company with several branches, users with a role
per branch, the seven voucher types, ledgers and reports.

Work phase by phase: finish the backend APIs, wire them into the frontend, then move on. All
accounting maths and business rules stay in backend services.

## 1. Setup

**Backend:** Express + TypeScript, Mongoose, env config. Modular folders with routes,
middleware, controllers, services and models kept apart. Central error handler, Zod
validation, one response and error format for every API.

**Frontend:** React + TypeScript on Vite, routing, axios, TanStack Query (or Redux Toolkit).
The common app layout, and reusable form, table, modal and input components.

## 2. Auth and users

**Backend:** User model, bcrypt for passwords, JWT access + refresh tokens. APIs for login,
refresh, logout, logout from all devices, current user and change password. Auth middleware.

**Frontend:** login page. Access token kept in memory only, refresh token in an HttpOnly
cookie. Protected routes, logout, a profile section, and handling of expired sessions.

## 3. Companies and branches

**Backend:** Company and Branch models with CRUD APIs; a branch belongs to a company. Data is
branch-specific. Company and branch context comes from the logged-in user on the server,
never from the request body.

**Frontend:** company and branch pages, the list of branches, and a branch switcher in the top
nav that changes the selected branch.

## 4. Roles and permissions

**Backend:** Role, Permission and user-branch-role models. Default roles: Admin, Accountant,
Clerk, Viewer. Permissions by module: `voucher.create`, `voucher.post`, `voucher.edit`,
`voucher.cancel`, `voucher.delete`, `report.view`. Permission middleware, checked on every
protected API. The same user can have a different role in each branch.

**Frontend:** roles page where Admin ticks permissions in a checkbox grid. Menus and buttons
show or hide by permission.

## 5. Masters

These need to exist before any voucher can be made.

- **Chart of accounts:** groups are asset, liability, equity, income and expense. Seed Cash,
  Bank, Customers, Suppliers, Sales, Sales Returns, Purchases, Purchase Returns, VAT Input,
  VAT Output, Discount Allowed, Round Off and Capital. CRUD.
- **Customers and suppliers** (one Party model with a type): name, contact details, credit
  limit. CRUD.
- **Items:** name, price, VAT %. CRUD.
- **Tax:** 5% and 0%. CRUD.

**Frontend:** a page for each, using the same reusable form and list table.

## 6. Financial years and lock date

**Backend:** a financial year per company, with selection and validation of the year for a
date. A period lock date: nothing dated before it can be posted or edited.

**Frontend:** financial year page showing the active year. Users with permission can set the
lock date. A clear message when a period is locked.

## 7. Voucher numbering

Types: Sales Invoice (SI), Purchase Invoice (PI), Receipt (RV), Payment (PV), Journal (JV),
Credit Note (CN), Debit Note (DN).

**Backend:**

- The server makes the numbers, with a separate counter per company + branch + type +
  financial year.
- Saves at the same moment must still get unique, continuous numbers.
- The client can't send or change a number.
- A preview API for the next number.
- Drafts get no number until they're posted (L3).

**Frontend:** show the next-number preview with the type and year, and the real number after
saving or posting. The number is never editable.

## 8. Vouchers and the accounting

**Backend:** Voucher model with its lines (embedded or separate) and a LedgerEntry model.
Date, type, party, items, qty, rate, discount, tax and total. One shared calculation service.
Every posted voucher must have debit = credit, and the voucher and its ledger rows save in one
MongoDB transaction.

What each voucher posts:

| Voucher          | Debit                | Credit              |
| ---------------- | -------------------- | ------------------- |
| Sales Invoice    | Customer             | Sales, VAT Output   |
| Purchase Invoice | Purchases, VAT Input | Supplier            |
| Receipt          | Cash or Bank         | Customer            |
| Payment          | Supplier             | Cash or Bank        |
| Journal          | rows the user enters | total Dr = total Cr |

Credit and debit notes (L2): build them and write down what they post.

Maths for each line:

- line amount = qty × rate
- discount = line amount × discount % / 100
- net = line amount − discount
- VAT = net × VAT % / 100
- line total = net + VAT
- round each line to 2 decimals, half-up; any leftover difference goes to Round Off
- no plain JavaScript floats for money, anywhere

**Frontend:** one voucher form for every type, with an editable line grid (items, or ledger
rows for a journal) and live totals. Debit and credit shown clearly, errors under each field,
and no double submit. Credit and debit note forms (L2).

## 9. Ledgers

**Backend:** ledger rows are created when a voucher is posted and link back to it, with
account, branch, date, debit and credit. Account-wise and party-wise queries with opening,
running and closing balances. Editing a posted voucher updates its rows correctly, and
cancelling reverses them.

**Frontend:** account, customer and supplier ledger pages with the transaction history, Dr /
Cr amounts and opening, running and closing balances.

## 10. Voucher console

**Backend:**

- One list API for all types: filter by number, type, date, party, amount, status and user,
  with search and server-side pagination. A detail API.
- Status goes draft → posted → cancelled.
- A posted voucher can be edited only with permission and after the lock date. The edit
  replaces the old ledger rows in one transaction, keeps the number and bumps the version.
- Cancel needs a reason and reverses the ledger rows. Only drafts can be deleted.
- An invoice with a linked receipt can't be cancelled until the receipt is unlinked.
- Copy as a new draft, and bulk post (L3).

**Frontend:** list page with search, filters and pagination. Detail page with the status and
its ledger rows. Edit, Post, Cancel and Delete shown by permission, and a reason dialog for
cancel. Copy as new draft and print / PDF (L3).

## 11. Audit trail

**Backend:** an AuditLog row for every voucher create, edit, post, cancel and delete, with the
user, time, branch, action, voucher and IP address. Before and after values (L2). Audit rows
can never be edited or deleted. A history API. Log logins and failed logins (L3).

**Frontend:** a History tab on the voucher showing who did what and when, with before and
after values for changed fields (L2). An audit report with filters and export (L3).

## 12. Reports

All totals are worked out on the server with MongoDB aggregation, with date and branch
filters and Excel / CSV export.

- **L1:** account statement and party statement (opening, rows, running balance, closing),
  and the trial balance, where total debit must equal total credit.
- **L2:** day book, profit and loss, balance sheet, and an all-branches report for Admin with
  per-branch and combined totals.
- **L3:** party ageing (0–30, 31–60, 61–90, 90+ days) and a VAT report.

**Frontend:** a reports page, then one page for each report above, with filters and export.

## 13. UI polish

- **L1:** login page, branch switcher, navigation by permission, voucher forms with editable
  line grids, live totals, field errors, no duplicate saves.
- **L2:** thousand separators while typing and on blur, keeping the raw number underneath.
  Next-number preview, clear Dr / Cr, right-aligned amounts. Search with a 300 ms debounce,
  list filters kept in the URL, and loading, empty and error states. Keys: Enter for the next
  field, Insert for a new line, Ctrl+S to save, Esc to close. Ask before throwing away unsaved
  changes.
- **L3:** works at 1366 px and 768 px wide. After the session expires and the user logs in
  again, send them back to the page they were on.

## 14. Advanced (L3)

- Parties in a foreign currency, with an exchange rate (local currency per 1 unit of foreign).
- Maker-checker approval, where you can't approve your own voucher.
- Receipt allocation across several invoices, with Unpaid / Partly paid / Paid on the invoice.
- Copy as new draft, print and PDF, bulk posting.
- Audit report with filters and export.

## Priority

| Level         | What                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| L1, must have | Phases 1–5, plus the L1 parts of 7–12 and 13                                                                                         |
| L2, expected  | Financial years and lock date, finer permissions, numbering extras, editing posted vouchers, audit before / after, L2 reports and UI |
| L3, bonus     | Multi-currency, maker-checker, receipt allocation, the extra audit and UI features                                                   |

---

## Appendix (added at submission): what I built

This is here so you can compare the plan with the result. Where it went differently: the
branch switcher ended up at the top of the sidebar, not in the top nav. Export is CSV, not
Excel. The voucher form keys (Enter, Insert, Ctrl+S) and thousand separators while typing
didn't get done. Esc and the "discard changes?" prompt did.

### Data models

Fields are trimmed to the important ones. Money is stored as integer fils.

| Model            | Scope            | Key fields                                                                                                                                                                                                                                                   |
| ---------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Company`        | global           | `code`, `name`, `baseCurrency`, `trn`, `lockDate`, `makerChecker`                                                                                                                                                                                            |
| `Branch`         | company          | `companyId`, `code` (DXB), `name`                                                                                                                                                                                                                            |
| `FinancialYear`  | company          | `companyId`, `code` (2026), `startDate`, `endDate`, `isClosed`                                                                                                                                                                                               |
| `Account`        | company          | `companyId`, `code`, `name`, `group` (asset, liability, equity, income, expense), `systemKey` (CASH, SALES, …), `isCashBank`                                                                                                                                 |
| `Tax`            | company          | `companyId`, `code` (VAT5, VAT0), `rate`                                                                                                                                                                                                                     |
| `Party`          | company          | `companyId`, `type` (customer, supplier), `code`, `name`, `currency`, `creditLimit`                                                                                                                                                                          |
| `Item`           | company          | `companyId`, `code`, `name`, `unit`, `price`, `taxId`                                                                                                                                                                                                        |
| `Voucher`        | branch           | `branchId`, `type`, `number` (null for drafts), `status` (draft, posted, cancelled), `date`, `financialYearId`, `partyId`, `lines[]`, `entries[]`, `allocations[]`, `totals`, `currency`, `exchangeRate`, `version`, `createdBy`, `postedBy`, `cancelReason` |
| `LedgerEntry`    | branch           | `voucherId`, `voucherNumber`, `date`, `accountId`, `partyId`, `debit`, `credit`, `foreignDebit`, `foreignCredit`, `isReversal`                                                                                                                               |
| `VoucherCounter` | branch           | unique `companyId + branchId + type + financialYearId`, `seq`                                                                                                                                                                                                |
| `AuditLog`       | any              | `action`, `userId`, `branchId`, `entityType`, `entityId`, `before`, `after`, `changes[] {path, from, to}`, `ipAddress`, `userAgent` (append-only)                                                                                                            |
| `User`           | global           | `name`, `email`, `passwordHash` (bcrypt), `status`, `lastLoginAt`                                                                                                                                                                                            |
| `Role`           | global           | `name` (Admin, Accountant, Clerk, Viewer, or custom), `permissions[]`                                                                                                                                                                                        |
| `Permission`     | global           | `key` = `module.action` (voucher.create, report.view, …)                                                                                                                                                                                                     |
| `UserBranchRole` | branch or global | `userId`, `companyId`, `branchId` (null = every branch), `roleId`                                                                                                                                                                                            |
| `RefreshSession` | user             | `tokenHash`, `previousTokenHash` (reuse detection), `expiresAt` (TTL index), `revokedAt`                                                                                                                                                                     |

### API

Everything is under `/api`. Every route except `/ping` and `/auth/login|refresh|logout` needs
`Authorization: Bearer …`, and branch routes also need `X-Branch-Id`. Full request and
response shapes are in Swagger (`/api-docs`) and the Postman collection (`postman/`).

| Area                  | Routes                                                                                                                                                                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health                | `GET /ping`                                                                                                                                                                                                                                                           |
| Auth                  | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, `/auth/change-password`; `GET /auth/me` (user with roles and permissions)                                                                                                                    |
| Roles and permissions | `GET /permissions` (columns of the tick grid), `GET /roles` (rows), `PUT /roles/{id}/permissions`                                                                                                                                                                     |
| Companies, branches   | `GET` / `POST /companies`, `GET` / `PATCH /companies/{id}`, `GET` / `POST /companies/{id}/branches`, `GET /branches/mine` (branches I can switch to), `GET` / `PATCH /branches/{id}`                                                                                  |
| Users                 | `GET` / `POST /users`, `GET` / `PATCH /users/{id}`, `PUT /users/{id}/roles`                                                                                                                                                                                           |
| Masters               | `GET` / `POST` and `GET` / `PATCH /{id}` on each of `/accounts`, `/taxes`, `/parties`, `/items`                                                                                                                                                                       |
| Financial years, lock | `GET` / `POST /financial-years`, `GET` / `PATCH /financial-years/{id}` (rename, close, reopen), `GET` / `PUT /periods/lock-date`, `GET /periods/check` (can a voucher on this date be posted or edited?)                                                              |
| Vouchers              | `GET /vouchers/next-number`, `POST /vouchers/preview` (calculate without saving), `GET` / `POST /vouchers`, `GET` / `PUT` / `DELETE /vouchers/{id}`, `POST /vouchers/{id}/post`, `/cancel`, `/copy`, `POST /vouchers/bulk-post`, `GET /vouchers/{id}/pdf`, `/history` |
| Ledgers               | `GET /ledgers/accounts/{id}`, `GET /ledgers/parties/{id}`                                                                                                                                                                                                             |
| Audit                 | `GET /audit-logs`, `GET /audit-logs/export` (CSV)                                                                                                                                                                                                                     |
| Reports               | `GET /reports/dashboard`, `/trial-balance`, `/profit-and-loss`, `/balance-sheet`, `/day-book`, `/party-ageing`, `/vat`                                                                                                                                                |
