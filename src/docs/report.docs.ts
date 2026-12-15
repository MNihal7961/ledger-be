import type { OpenAPIV3 } from "openapi-types";
import { errorResponse, json, unauthorized } from "./auth.docs.ts";

const tags = ["Reports"];
const security = [{ bearerAuth: [] }];

const query = (
  name: string,
  schema: OpenAPIV3.SchemaObject,
  description?: string,
): OpenAPIV3.ParameterObject => ({
  name,
  in: "query",
  schema,
  ...(description ? { description } : {}),
});

const common: OpenAPIV3.ParameterObject[] = [
  {
    name: "X-Branch-Id",
    in: "header",
    required: true,
    schema: { type: "string" },
  },
  query(
    "scope",
    { type: "string", enum: ["branch", "company"], default: "branch" },
    "branch: the selected branch. company: every branch of its company, with a figure per branch (byBranch) and the combined total; needs report.view on a company-wide role (Admin).",
  ),
  query(
    "format",
    { type: "string", enum: ["json", "csv"], default: "json" },
    "csv downloads the report (UTF-8, opens in Excel)",
  ),
];

const date = (name: string, description: string) =>
  query(name, { type: "string", format: "date" }, description);

const csvContent: OpenAPIV3.ResponseObject["content"] = {
  "text/csv": { schema: { type: "string" } },
};

const ok = (example: unknown): OpenAPIV3.ResponseObject => ({
  description: "OK (JSON, or CSV with format=csv)",
  content: { ...json({ type: "object" }, example), ...csvContent },
});

const errors = {
  400: errorResponse(
    "Codes: VALIDATION_ERROR, BRANCH_REQUIRED",
    "VALIDATION_ERROR",
    "Request validation failed",
    { to: "To date must be on or after the from date" },
  ),
  401: unauthorized,
  403: errorResponse(
    "Codes: AUTH_PERMISSION_DENIED (report.view), REPORT_SCOPE_DENIED (scope=company without a company-wide role)",
    "REPORT_SCOPE_DENIED",
    "The all-branches view needs report.view on a company-wide role (Admin)",
    { scope: "Not allowed" },
  ),
};

const amount = (value: string) => value;

export const reportPaths: OpenAPIV3.PathsObject = {
  "/reports/dashboard": {
    get: {
      tags,
      summary: "Dashboard",
      description:
        "Everything the home dashboard shows, in one request: financial-year-to-date income, expenses and net profit; cash and bank, receivables and payables at `asOf`; the last 12 months of income, expenses, cash in, cash out and month-end cash balance; receivables and payables by age; the top 5 customers by amount billed this financial year (invoices less credit notes, incl. VAT); voucher counts by status this financial year. Cancelled vouchers net out. Net figures keep their sign. Needs report.view.",
      security,
      parameters: [
        common[0] as OpenAPIV3.ParameterObject,
        common[1] as OpenAPIV3.ParameterObject,
        date("asOf", "Default today"),
      ],
      responses: {
        200: {
          description: "OK",
          content: json(
            { type: "object" },
            {
              report: "dashboard",
              scope: "branch",
              asOf: "2026-12-15",
              currency: "AED",
              financialYear: { code: "2026", from: "2026-01-01" },
              summary: {
                income: "4728.65",
                expenses: "1250.00",
                netProfit: "3478.65",
                cashAndBank: "16498.50",
                receivables: "1992.61",
                payables: "-1596.84",
              },
              months: [
                {
                  month: "2026-12",
                  income: "4728.65",
                  expenses: "1250.00",
                  netProfit: "3478.65",
                  cashIn: "18000.00",
                  cashOut: "1501.50",
                  cashBalance: "16498.50",
                },
              ],
              receivablesAgeing: {
                buckets: {
                  "0-30": "1992.61",
                  "31-60": "0.00",
                  "61-90": "0.00",
                  "90+": "0.00",
                },
                unapplied: "0.00",
                balance: "1992.61",
              },
              topCustomers: [
                {
                  party: { id: "…", code: "C001", name: "Al Noor Trading" },
                  amount: "4435.53",
                },
              ],
              vouchers: { draft: 0, posted: 24, cancelled: 7 },
            },
          ),
        },
        ...errors,
      },
    },
  },
  "/reports/trial-balance": {
    get: {
      tags,
      summary: "Trial Balance",
      description:
        "Every account with activity: opening balance (before `from`), debits and credits from `from` to `to`, and the closing balance in a debit or credit column. Total debit = total credit (`balanced`). Needs report.view.",
      security,
      parameters: [
        ...common,
        date(
          "from",
          "Start of the movement columns. Default: from the first entry (opening 0).",
        ),
        date("to", "Default today"),
      ],
      responses: {
        200: ok({
          report: "trial-balance",
          scope: "branch",
          branches: [{ id: "…", code: "DXB", name: "Dubai" }],
          period: { from: null, to: "2026-12-15" },
          rows: [
            {
              account: {
                id: "…",
                code: "1100",
                name: "Customers",
                group: "asset",
              },
              opening: { amount: "0.00", side: null },
              debit: amount("1566.83"),
              credit: amount("1000.00"),
              closingDebit: amount("566.83"),
              closingCredit: amount("0.00"),
            },
          ],
          totals: {
            openingDebit: "0.00",
            openingCredit: "0.00",
            debit: "2566.83",
            credit: "2566.83",
            closingDebit: "1566.83",
            closingCredit: "1566.83",
            balanced: true,
          },
        }),
        ...errors,
      },
    },
  },
  "/reports/profit-and-loss": {
    get: {
      tags,
      summary: "Profit and Loss",
      description:
        "Income (credit − debit) and expense (debit − credit) accounts for the period, and the net profit or loss. Returns accounts sit under income as a negative amount. Needs report.view.",
      security,
      parameters: [
        ...common,
        date("from", "Default: start of the financial year that contains `to`"),
        date("to", "Default today"),
      ],
      responses: {
        200: ok({
          report: "profit-and-loss",
          scope: "company",
          period: { from: "2026-01-01", to: "2026-12-15" },
          income: {
            rows: [
              {
                account: { code: "4000", name: "Sales", group: "income" },
                label: "Sales",
                amount: "1492.22",
                byBranch: [
                  { branchCode: "AUH", amount: "0.00" },
                  { branchCode: "DXB", amount: "1492.22" },
                ],
              },
            ],
            total: "1492.22",
          },
          expenses: { rows: [], total: "0.00" },
          netProfit: { amount: "1492.22", result: "profit" },
        }),
        ...errors,
      },
    },
  },
  "/reports/balance-sheet": {
    get: {
      tags,
      summary: "Balance Sheet",
      description:
        "Assets (debit − credit), liabilities and equity (credit − debit) at `asOf`. There are no year-end closing entries, so equity also shows the retained earnings of earlier years and the profit of the current financial year. `balanced` checks assets = liabilities + equity. Needs report.view.",
      security,
      parameters: [...common, date("asOf", "Default today")],
      responses: {
        200: ok({
          report: "balance-sheet",
          asOf: "2026-12-15",
          assets: {
            rows: [
              {
                account: { code: "1010", name: "Bank" },
                label: "Bank",
                amount: "1000.00",
              },
              {
                account: { code: "1100", name: "Customers" },
                label: "Customers",
                amount: "566.83",
              },
            ],
            total: "1566.83",
          },
          liabilities: {
            rows: [
              {
                account: { code: "2100", name: "VAT Output" },
                label: "VAT Output",
                amount: "74.61",
              },
            ],
            total: "74.61",
          },
          equity: {
            rows: [
              {
                account: null,
                label: "Profit for the year (FY 2026)",
                amount: "1492.22",
              },
            ],
            total: "1492.22",
          },
          totals: {
            assets: "1566.83",
            liabilitiesAndEquity: "1566.83",
            difference: "0.00",
            balanced: true,
          },
        }),
        ...errors,
      },
    },
  },
  "/reports/day-book": {
    get: {
      tags,
      summary: "Day Book",
      description:
        "Every posted voucher in the period with its ledger rows, in date order, paged by voucher. A cancelled voucher appears twice: as posted and as its reversal (`isReversal`). Totals cover the whole period. Needs report.view.",
      security,
      parameters: [
        ...common,
        date("from", "Default: same day as `to`"),
        date("to", "Default today"),
        query(
          "type",
          { type: "string", example: "SI,RV" },
          "Voucher types, comma-separated",
        ),
        query("page", { type: "integer", minimum: 1, default: 1 }),
        query("limit", {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 20,
        }),
      ],
      responses: {
        200: ok({
          report: "day-book",
          period: { from: "2026-12-15", to: "2026-12-15" },
          vouchers: [
            {
              voucherId: "…",
              isReversal: false,
              date: "2026-12-15",
              number: "DXB-RV-2026-00001",
              type: "RV",
              typeName: "Receipt",
              branch: { code: "DXB" },
              party: { code: "C001", name: "Al Noor Trading" },
              narration: "",
              debit: "1000.00",
              credit: "1000.00",
              rows: [
                {
                  account: { code: "1010", name: "Bank" },
                  party: null,
                  debit: "1000.00",
                  credit: "0.00",
                },
                {
                  account: { code: "1100", name: "Customers" },
                  party: { code: "C001" },
                  debit: "0.00",
                  credit: "1000.00",
                },
              ],
            },
          ],
          totals: { debit: "1000.00", credit: "1000.00", balanced: true },
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
        ...errors,
      },
    },
  },
  "/reports/party-ageing": {
    get: {
      tags,
      summary: "Party ageing",
      description:
        "Each customer's (or supplier's) balance at `asOf`, split by the age of what is still open: 0–30, 31–60, 61–90 and 90+ days. Payments settle the oldest amounts first (FIFO). Payments with nothing left to settle show as `unapplied` (an advance). Needs report.view.",
      security,
      parameters: [
        ...common,
        query("partyType", {
          type: "string",
          enum: ["customer", "supplier"],
          default: "customer",
        }),
        date("asOf", "Default today"),
      ],
      responses: {
        200: ok({
          report: "party-ageing",
          partyType: "customer",
          asOf: "2026-12-15",
          buckets: ["0-30", "31-60", "61-90", "90+"],
          parties: [
            {
              party: { code: "C001", name: "Al Noor Trading" },
              buckets: {
                "0-30": "566.83",
                "31-60": "0.00",
                "61-90": "0.00",
                "90+": "0.00",
              },
              unapplied: "0.00",
              balance: "566.83",
            },
          ],
          totals: {
            buckets: {
              "0-30": "566.83",
              "31-60": "0.00",
              "61-90": "0.00",
              "90+": "0.00",
            },
            unapplied: "0.00",
            balance: "566.83",
          },
        }),
        ...errors,
        409: errorResponse(
          "A system account is missing",
          "COMPANY_SETUP_INCOMPLETE",
          "The company has no CUSTOMERS system account",
        ),
      },
    },
  },
  "/reports/vat": {
    get: {
      tags,
      summary: "VAT report",
      description:
        "Taxable amounts and VAT by tax code from posted invoices and notes (sales: SI − CN, purchases: PI − DN), and the VAT Output / VAT Input movement from the ledger. The difference is shown as `adjustments` (e.g. journals). Net VAT = output − input. Needs report.view.",
      security,
      parameters: [
        ...common,
        date("from", "Default: start of the financial year that contains `to`"),
        date("to", "Default today"),
      ],
      responses: {
        200: ok({
          report: "vat",
          period: { from: "2026-01-01", to: "2026-12-15" },
          byRate: [
            {
              taxCode: "VAT5",
              rate: 5,
              sales: { net: "1492.22", vat: "74.61" },
              purchases: { net: "0.00", vat: "0.00" },
            },
          ],
          totals: {
            salesNet: "1492.22",
            outputVat: "74.61",
            purchasesNet: "0.00",
            inputVat: "0.00",
          },
          ledger: {
            outputVat: "74.61",
            inputVat: "0.00",
            netPayable: "74.61",
            result: "payable",
          },
          adjustments: { outputVat: "0.00", inputVat: "0.00" },
        }),
        ...errors,
      },
    },
  },
};
