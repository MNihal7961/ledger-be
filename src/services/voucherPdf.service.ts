import PDFDocument from "pdfkit";
import { BranchModel } from "../models/branch.model.ts";
import { CompanyModel } from "../models/company.model.ts";
import type { BranchContext } from "../types/express.d.ts";
import { formatDateOnly } from "../utils/date.ts";
import { getVoucher } from "./voucher.service.ts";

type Voucher = Awaited<ReturnType<typeof getVoucher>>;
type Pdf = PDFKit.PDFDocument;

type Column = {
  label: string;
  width: number;
  align?: "left" | "right";
};

type Letterhead = {
  name: string;
  address: string;
  trn: string;
  phone: string;
  email: string;
  baseCurrency: string;
  branch: string;
  branchAddress: string;
};

const MARGIN = 40;
const PAGE_WIDTH = 595.28;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const ROW_PADDING = 4;
const MUTED = "#555555";
const RULE = "#cccccc";

const PARTY_LABEL: Record<string, string> = {
  SI: "Customer",
  CN: "Customer",
  PI: "Supplier",
  DN: "Supplier",
  RV: "Received from",
  PV: "Paid to",
};

const bottomLimit = (doc: Pdf) => doc.page.height - MARGIN - 40;

const ensureSpace = (doc: Pdf, height: number) => {
  if (doc.y + height > bottomLimit(doc)) {
    doc.addPage();
    return true;
  }
  return false;
};

const rule = (doc: Pdf, y = doc.y) => {
  doc
    .moveTo(MARGIN, y)
    .lineTo(PAGE_WIDTH - MARGIN, y)
    .lineWidth(0.5)
    .strokeColor(RULE)
    .stroke();
};

const rowHeight = (doc: Pdf, columns: Column[], cells: string[]) =>
  Math.max(
    ...columns.map((column, i) =>
      doc.heightOfString(cells[i] ?? "", { width: column.width - 6 }),
    ),
  ) +
  ROW_PADDING * 2;

const drawRow = (
  doc: Pdf,
  columns: Column[],
  cells: string[],
  bold = false,
) => {
  doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
  const height = rowHeight(doc, columns, cells);
  const top = doc.y;
  let x = MARGIN;
  columns.forEach((column, i) => {
    doc.fillColor("#000000").text(cells[i] ?? "", x + 3, top + ROW_PADDING, {
      width: column.width - 6,
      align: column.align ?? "left",
    });
    x += column.width;
  });
  doc.y = top + height;
  rule(doc);
  doc.x = MARGIN;
};

const drawTable = (doc: Pdf, columns: Column[], rows: string[][]) => {
  const header = columns.map((column) => column.label);
  ensureSpace(doc, 40);
  drawRow(doc, columns, header, true);
  for (const cells of rows) {
    doc.font("Helvetica").fontSize(9);
    if (ensureSpace(doc, rowHeight(doc, columns, cells))) {
      drawRow(doc, columns, header, true);
    }
    drawRow(doc, columns, cells);
  }
};

const widths = (...parts: number[]) => {
  const total = parts.reduce((sum, part) => sum + part, 0);
  return parts.map((part) => (part / total) * CONTENT_WIDTH);
};

const columnsOf = (spec: [string, number, ("left" | "right")?][]): Column[] => {
  const sizes = widths(...spec.map(([, size]) => size));
  return spec.map(([label, , align], i) => ({
    label,
    width: sizes[i] ?? 0,
    ...(align ? { align } : {}),
  }));
};

const drawHeader = (doc: Pdf, voucher: Voucher, letterhead: Letterhead) => {
  const top = MARGIN;
  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor("#000000")
    .text(letterhead.name, MARGIN, top, { width: CONTENT_WIDTH * 0.6 });
  doc.font("Helvetica").fontSize(9).fillColor(MUTED);
  const details = [
    letterhead.address,
    letterhead.trn && `TRN: ${letterhead.trn}`,
    [letterhead.phone, letterhead.email].filter(Boolean).join("  ·  "),
    `Branch: ${letterhead.branch}`,
    letterhead.branchAddress,
  ].filter((line): line is string => Boolean(line));
  for (const line of details) {
    doc.text(line, { width: CONTENT_WIDTH * 0.6 });
  }
  const leftBottom = doc.y;

  const right = MARGIN + CONTENT_WIDTH * 0.55;
  const rightWidth = CONTENT_WIDTH * 0.45;
  doc
    .font("Helvetica-Bold")
    .fontSize(14)
    .fillColor("#000000")
    .text(voucher.typeName.toUpperCase(), right, top, {
      width: rightWidth,
      align: "right",
    });
  doc.font("Helvetica").fontSize(10);
  const meta = [
    `No: ${voucher.number ?? "Not posted"}`,
    `Date: ${voucher.date}`,
    voucher.reference && `Reference: ${voucher.reference}`,
    voucher.financialYear && `Financial year: ${voucher.financialYear}`,
  ].filter((line): line is string => Boolean(line));
  for (const line of meta) {
    doc.text(line, right, doc.y, { width: rightWidth, align: "right" });
  }

  doc.y = Math.max(leftBottom, doc.y) + 10;
  doc.x = MARGIN;
  rule(doc);
  doc.moveDown(0.6);
};

const drawParties = (doc: Pdf, voucher: Voucher, letterhead: Letterhead) => {
  doc.font("Helvetica").fontSize(10).fillColor("#000000");
  if (voucher.party) {
    doc
      .font("Helvetica-Bold")
      .text(`${PARTY_LABEL[voucher.type] ?? "Party"}: `, MARGIN, doc.y, {
        continued: true,
      })
      .font("Helvetica")
      .text(`${voucher.party.name} (${voucher.party.code})`);
  }
  if (voucher.cashBankAccount) {
    doc
      .font("Helvetica-Bold")
      .text("Cash/Bank: ", { continued: true })
      .font("Helvetica")
      .text(
        `${voucher.cashBankAccount.name} (${voucher.cashBankAccount.code})`,
      );
  }
  const currency = voucher.currency ?? letterhead.baseCurrency;
  if (currency !== letterhead.baseCurrency) {
    doc
      .font("Helvetica-Bold")
      .text("Currency: ", { continued: true })
      .font("Helvetica")
      .text(
        `${currency} at ${voucher.exchangeRate} ${letterhead.baseCurrency} per 1 ${currency}`,
      );
  }
  doc.moveDown(0.8);
};

const drawBody = (doc: Pdf, voucher: Voucher) => {
  if (voucher.lines.length > 0) {
    drawTable(
      doc,
      columnsOf([
        ["#", 3],
        ["Item", 26],
        ["Qty", 8, "right"],
        ["Rate", 11, "right"],
        ["Disc %", 7, "right"],
        ["Net", 12, "right"],
        ["VAT", 11, "right"],
        ["Total", 12, "right"],
      ]),
      voucher.lines.map((line, i) => [
        String(i + 1),
        [`${line.itemCode} ${line.itemName}`, line.description, line.taxCode]
          .filter(Boolean)
          .join("\n"),
        String(line.qty),
        line.rate,
        String(line.discountPercent),
        line.net,
        line.vat,
        line.total,
      ]),
    );
  } else if (voucher.entries.length > 0) {
    drawTable(
      doc,
      columnsOf([
        ["Account", 26],
        ["Party", 22],
        ["Description", 24],
        ["Debit", 14, "right"],
        ["Credit", 14, "right"],
      ]),
      voucher.entries.map((entry) => [
        entry.account ? `${entry.account.code} ${entry.account.name}` : "",
        entry.party ? entry.party.name : "",
        entry.description,
        entry.debit === "0.00" ? "" : entry.debit,
        entry.credit === "0.00" ? "" : entry.credit,
      ]),
    );
  } else if (voucher.allocations.length > 0) {
    doc.font("Helvetica-Bold").fontSize(10).text("Against invoices");
    doc.moveDown(0.3);
    drawTable(
      doc,
      columnsOf([
        ["Invoice", 60],
        ["Amount", 40, "right"],
      ]),
      voucher.allocations.map((allocation) => [
        allocation.invoiceNumber,
        allocation.amount,
      ]),
    );
  }
  doc.moveDown(0.8);
};

const drawTotals = (doc: Pdf, voucher: Voucher, letterhead: Letterhead) => {
  const currency = voucher.currency ?? letterhead.baseCurrency;
  const foreign = currency !== letterhead.baseCurrency;
  const isItem = voucher.lines.length > 0;
  const rows: [string, string][] = isItem
    ? [
        ["Amount", voucher.totals.amount],
        ["Discount", voucher.totals.discount],
        ["Net", voucher.totals.net],
        ["VAT", voucher.totals.vat],
        ...(voucher.totals.roundOff === "0.00"
          ? []
          : ([["Round off", voucher.totals.roundOff]] as [string, string][])),
      ]
    : [];
  rows.push([`Total (${currency})`, voucher.totals.total]);
  if (foreign) {
    rows.push([`Total (${letterhead.baseCurrency})`, voucher.baseTotals.total]);
    if (voucher.exchangeDifference !== "0.00") {
      rows.push(["Exchange gain/(loss)", voucher.exchangeDifference]);
    }
  }

  ensureSpace(doc, rows.length * 16 + 10);
  const labelX = MARGIN + CONTENT_WIDTH * 0.55;
  const labelWidth = CONTENT_WIDTH * 0.25;
  const valueX = labelX + labelWidth;
  const valueWidth = CONTENT_WIDTH * 0.2;
  rows.forEach(([label, value], i) => {
    const last = i === rows.length - 1 || label.startsWith("Total");
    const y = doc.y;
    doc
      .font(last ? "Helvetica-Bold" : "Helvetica")
      .fontSize(10)
      .fillColor("#000000")
      .text(label, labelX, y, { width: labelWidth })
      .text(value, valueX, y, { width: valueWidth, align: "right" });
    doc.y = y + 15;
  });
  doc.x = MARGIN;
  doc.moveDown(0.8);
};

const drawFooter = (doc: Pdf, voucher: Voucher) => {
  doc.x = MARGIN;
  if (voucher.narration) {
    ensureSpace(doc, 40);
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .text("Narration", MARGIN, doc.y)
      .font("Helvetica")
      .text(voucher.narration, { width: CONTENT_WIDTH });
    doc.moveDown(0.8);
  }
  if (voucher.cancellation) {
    ensureSpace(doc, 40);
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#b00020")
      .text("Cancelled", MARGIN, doc.y)
      .font("Helvetica")
      .text(
        [
          voucher.cancellation.by?.name,
          voucher.cancellation.at &&
            formatDateOnly(new Date(voucher.cancellation.at)),
          voucher.cancellation.reason,
        ]
          .filter(Boolean)
          .join(" · "),
        { width: CONTENT_WIDTH },
      )
      .fillColor("#000000");
    doc.moveDown(0.8);
  }

  ensureSpace(doc, 70);
  doc.moveDown(2);
  const y = doc.y;
  const third = CONTENT_WIDTH / 3;
  const signatures: [string, string][] = [
    ["Prepared by", voucher.createdBy?.name ?? ""],
    ["Approved by", voucher.postedBy?.name ?? ""],
    ["Received by", ""],
  ];
  signatures.forEach(([label, name], i) => {
    const x = MARGIN + third * i;
    doc
      .moveTo(x + 10, y)
      .lineTo(x + third - 10, y)
      .lineWidth(0.5)
      .strokeColor("#000000")
      .stroke();
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(MUTED)
      .text(name ? `${label}: ${name}` : label, x + 10, y + 4, {
        width: third - 20,
        align: "center",
      });
  });
  doc.fillColor("#000000");
};

const drawStamp = (doc: Pdf, text: string) => {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.save();
    doc
      .rotate(-30, { origin: [PAGE_WIDTH / 2, doc.page.height / 2] })
      .font("Helvetica-Bold")
      .fontSize(80)
      .fillColor("#d32f2f")
      .fillOpacity(0.15)
      .text(text, 0, doc.page.height / 2 - 40, {
        width: PAGE_WIDTH,
        align: "center",
        lineBreak: false,
      });
    doc.restore();
  }
};

const drawPageNumbers = (doc: Pdf, printedAt: string) => {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - MARGIN;
    doc.page.margins.bottom = 0;
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(MUTED)
      .text(`Printed ${printedAt}`, MARGIN, y, {
        width: CONTENT_WIDTH / 2,
        lineBreak: false,
      })
      .text(
        `Page ${i - range.start + 1} of ${range.count}`,
        MARGIN + CONTENT_WIDTH / 2,
        y,
        { width: CONTENT_WIDTH / 2, align: "right", lineBreak: false },
      );
    doc.page.margins.bottom = MARGIN;
  }
};

const render = (doc: Pdf, voucher: Voucher, letterhead: Letterhead) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    drawHeader(doc, voucher, letterhead);
    drawParties(doc, voucher, letterhead);
    drawBody(doc, voucher);
    drawTotals(doc, voucher, letterhead);
    drawFooter(doc, voucher);
    if (voucher.status === "draft") drawStamp(doc, "DRAFT");
    if (voucher.status === "cancelled") drawStamp(doc, "CANCELLED");
    drawPageNumbers(
      doc,
      new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC",
    );
    doc.end();
  });

export const voucherPdf = async (ctx: BranchContext, voucherId: string) => {
  const [voucher, company, branch] = await Promise.all([
    getVoucher(ctx, voucherId),
    CompanyModel.findById(ctx.companyId)
      .select("name address trn phone email baseCurrency")
      .lean(),
    BranchModel.findById(ctx.branchId).select("name address").lean(),
  ]);
  const letterhead: Letterhead = {
    name: company?.name ?? "",
    address: company?.address ?? "",
    trn: company?.trn ?? "",
    phone: company?.phone ?? "",
    email: company?.email ?? "",
    baseCurrency: company?.baseCurrency ?? "AED",
    branch: branch?.name ?? ctx.branchCode,
    branchAddress: branch?.address ?? "",
  };
  const title = `${voucher.typeName} ${voucher.number ?? "draft"}`;
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    bufferPages: true,
    info: { Title: title, Author: letterhead.name },
  });
  const pdf = await render(doc, voucher, letterhead);
  const filename = `${(voucher.number ?? `${voucher.type}-draft-${voucher.id}`).replace(/[^A-Za-z0-9._-]+/g, "-")}.pdf`;
  return { filename, pdf };
};
