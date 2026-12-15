# ledger-be

Express + TypeScript API backed by MongoDB (Mongoose), with JWT authentication and
database-driven, branch-aware permissions.

## Getting started

Requires Node 22.18 or newer (it runs `.ts` files directly).

```bash
npm install
cp .env.example .env   # then fill in MONG_DB_URI, JWT_ACCESS_SECRET and SEED_ADMIN_*
npm run seed           # permissions, roles, Admin, demo company/branches and test users
npm run dev
```

- API: http://localhost:4000/api/ping
- Swagger docs: http://localhost:4000/api-docs (raw spec at `/api-docs.json`)
- Authentication guide: [docs/authentication.md](docs/authentication.md)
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

## Scripts

| Script              | What it does                                              |
| ------------------- | --------------------------------------------------------- |
| `npm run dev`       | Run from `src/`, restart on file changes                  |
| `npm run build`     | Compile `src/` to `dist/`                                 |
| `npm start`         | Run the compiled build                                    |
| `npm run typecheck` | Type-check `src/` and `tests/`                            |
| `npm run seed`      | Seed permissions, roles, Admin, demo company and users (idempotent) |
| `npm test`          | Run the test suite against an in-memory MongoDB           |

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
├── config/        # env variables, MongoDB connection, permission catalog
├── controllers/   # read the request, call a service, send the response
├── docs/          # OpenAPI (Swagger) spec, one file per module
├── middlewares/   # auth, permissions, CSRF, request logger, 404 and error handlers
├── models/        # Mongoose schemas and models
├── routes/        # URL → controller mapping; index.ts mounts each module under /api
├── scripts/       # one-off scripts (seed)
├── services/      # business logic and database access
├── types/         # shared TypeScript types
├── utils/         # logger, ApiError, tokens, passwords, cookies
├── validators/    # Zod request schemas
├── app.ts         # Express app: middleware, routes, docs, error handling
└── server.ts      # entry point: connect to MongoDB, then start listening
tests/             # node:test + supertest, in-memory MongoDB
```

A request flows `routes → controllers → services → models`. Controllers don't talk to the
database, and services don't touch `req`/`res`.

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
{ "error": { "code": "AUTH_INVALID_CREDENTIALS", "message": "Invalid email or password", "fields": {} } }
```

`fields` maps request fields to messages for validation errors. Unexpected errors return
`500 INTERNAL_SERVER_ERROR` without internal details and are logged with their stack trace.

## Logs

Every request is logged to the console and to `logs/combined.log`; errors also go to
`logs/error.log`. In production (`NODE_ENV=production`) console output is JSON.
