import { format, isValid, parseISO } from "date-fns";
import Papa from "papaparse";
import * as XLSX from "xlsx";

import {
  categoriesFor,
  CURRENCY_CODES,
  isCurrencyCode,
  isValidIsoDate,
  validateTransaction,
  type CurrencyCode,
  type Transaction,
  type TransactionInput,
  type TransactionType,
} from "@/lib/finance";

export const PRIMARY_EXTENSION = ".pdf" as const;
export const OPTIONAL_EXTENSIONS = [".csv", ".xlsx", ".xls"] as const;
export const ACCEPTED_EXTENSIONS = [PRIMARY_EXTENSION, ...OPTIONAL_EXTENSIONS] as const;
export const ACCEPTED_MIME_TYPES = [
  "application/pdf",
  "text/csv",
  "application/csv",
  "text/comma-separated-values",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
] as const;
export const MAX_STATEMENT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (matches DB & Storage limit)

export type StatementFileFormat = "pdf" | "csv" | "xlsx" | "xls";
export type DateFormatPreference = "auto" | "DMY" | "MDY" | "YMD";

export function detectStatementFormat(fileName: string): StatementFileFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".xls")) return "xls";
  return null;
}

export function validateStatementFile(file: {
  name: string;
  size: number;
  type?: string;
}): string | null {
  const fmt = detectStatementFormat(file.name);
  if (!fmt) {
    return "Unsupported file type. Upload a PDF bank statement (recommended), or a CSV, XLSX, or XLS file.";
  }
  if (file.size <= 0) {
    return "That file is empty. Please select a valid bank statement.";
  }
  if (file.size > MAX_STATEMENT_FILE_BYTES) {
    return "That file is larger than 10 MB. Please upload a statement up to 10 MB.";
  }
  if (file.type) {
    const normalizedType = file.type.toLowerCase();
    if (
      fmt === "pdf" &&
      normalizedType !== "application/pdf" &&
      normalizedType !== "application/octet-stream"
    ) {
      return "This file's type does not match a PDF document. Please select a valid PDF bank statement.";
    }
  }
  return null;
}

/** Validates file header magic bytes so disguised files are rejected before parsing. */
export function validateStatementBytes(
  formatType: StatementFileFormat,
  bytes: Uint8Array,
): string | null {
  if (bytes.length === 0) {
    return "This file is empty and cannot be read.";
  }

  if (formatType === "pdf") {
    // Allow leading whitespace/BOM before %PDF- header within first 1024 bytes per PDF spec.
    const head = new TextDecoder("ascii").decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
    if (!head.includes("%PDF-")) {
      return "This file does not appear to be a valid PDF document (missing %PDF header).";
    }
  }

  if (formatType === "xlsx") {
    const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip) {
      return "This file does not appear to be a valid XLSX workbook.";
    }
  }

  return null;
}

/* ---------- PDF coordinate text extraction ---------- */

export interface PdfPositionedItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

export interface ParsedStatementTable {
  ok: true;
  format: StatementFileFormat;
  headers: string[];
  rows: string[][];
  pageCount: number;
  detectedCurrency: CurrencyCode | null;
  warnings: string[];
}

export type StatementParseFailureReason =
  "scanned_pdf" | "password_protected" | "invalid_file" | "no_transactions_found" | "parse_error";

export interface ParsedStatementError {
  ok: false;
  reason: StatementParseFailureReason;
  message: string;
}

export type StatementParseResult = ParsedStatementTable | ParsedStatementError;

interface PdfVisualLine {
  page: number;
  y: number;
  items: PdfPositionedItem[];
  text: string;
}

const PDF_ROW_Y_TOLERANCE = 3.5;

function clusterItemsIntoLines(pages: PdfPositionedItem[][]): PdfVisualLine[] {
  const allLines: PdfVisualLine[] = [];

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const pageItems = (pages[pageIndex] ?? []).filter((item) => item.str.trim().length > 0);
    // Sort top-to-bottom (higher y first in PDF coordinates), then left-to-right.
    const sorted = [...pageItems].sort((a, b) => {
      if (Math.abs(b.y - a.y) > PDF_ROW_Y_TOLERANCE) return b.y - a.y;
      return a.x - b.x;
    });

    const pageLines: { y: number; items: PdfPositionedItem[] }[] = [];
    for (const item of sorted) {
      const existing = pageLines.find((line) => Math.abs(line.y - item.y) <= PDF_ROW_Y_TOLERANCE);
      if (existing) {
        existing.items.push(item);
      } else {
        pageLines.push({ y: item.y, items: [item] });
      }
    }

    for (const line of pageLines) {
      line.items.sort((a, b) => a.x - b.x);
      const text = line.items
        .map((item) => item.str.trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text) {
        allLines.push({ page: pageIndex + 1, y: line.y, items: line.items, text });
      }
    }
  }

  return allLines;
}

/** Detects explicit currency codes or unambiguous symbols present in statement text. */
export function detectExplicitCurrency(text: string): CurrencyCode | null {
  const found = new Set<CurrencyCode>();

  // Check explicit ISO codes as standalone tokens or in headers like "(INR)" / "Amount (USD)".
  for (const code of CURRENCY_CODES) {
    const regex = new RegExp(`\\b${code}\\b`, "i");
    if (regex.test(text)) {
      found.add(code);
    }
  }

  // Check unambiguous currency symbols only (avoid bare "$" and ambiguous "Rs." used across multiple currencies).
  if (text.includes("₹")) found.add("INR");
  if (text.includes("€")) found.add("EUR");
  if (text.includes("£")) found.add("GBP");
  if (/\bCA\$/i.test(text)) found.add("CAD");
  if (/\bA\$/i.test(text)) found.add("AUD");
  if (/\bS\$/i.test(text)) found.add("SGD");

  // Only pre-select if exactly one currency is unambiguously indicated.
  if (found.size === 1) {
    return [...found][0] ?? null;
  }
  return null;
}

type SemanticColumnKey =
  | "date"
  | "description"
  | "reference"
  | "debit"
  | "credit"
  | "amount"
  | "type"
  | "balance"
  | "currency"
  | "category"
  | "paymentMethod";

interface HeaderMatch {
  key: SemanticColumnKey;
  label: string;
  xStart: number;
  xEnd: number;
}

function classifyHeaderCell(raw: string): SemanticColumnKey | null {
  const norm = raw
    .toLowerCase()
    .replace(/[^a-z0-9/ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!norm) return null;

  if (/\b(txn|transaction|value|post|posting)?\s*date\b/.test(norm) || norm === "date") {
    return "date";
  }
  if (/\b(description|particulars|narration|details|merchant|remarks|memo|payee)\b/.test(norm)) {
    return "description";
  }
  if (/\b(ref|reference|utr|chq|cheque|check|txn id|transaction id|voucher)\b/.test(norm)) {
    return "reference";
  }
  if (/\b(debit|withdrawal|withdrawals|dr|paid out|outflow|spent)\b/.test(norm)) {
    return "debit";
  }
  if (/\b(credit|deposit|deposits|cr|paid in|inflow|received)\b/.test(norm)) {
    return "credit";
  }
  if (/\b(balance|closing balance|running balance|bal)\b/.test(norm)) {
    return "balance";
  }
  if (/\b(amount|amt|value|sum)\b/.test(norm)) {
    return "amount";
  }
  if (/\b(type|dr\/cr|d\/c|direction)\b/.test(norm)) {
    return "type";
  }
  if (/\b(currency|curr|ccy)\b/.test(norm)) {
    return "currency";
  }
  if (/\b(category|cat)\b/.test(norm)) {
    return "category";
  }
  if (/\b(payment method|method|mode|channel)\b/.test(norm)) {
    return "paymentMethod";
  }

  return null;
}

const DATE_TOKEN_START_REGEX =
  /^(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[\s-](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s-]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/i;

/** Matches plain integers/decimals, international grouping (1,234.56), or Indian grouping (1,23,456.78). */
const VALID_NUMBER_NO_COMMA_REGEX = /^\d+(?:\.\d{1,2})?$/;
const VALID_INTL_GROUPING_REGEX = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/;
const VALID_INDIAN_GROUPING_REGEX = /^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d{1,2})?$/;

function isValidGroupedNumber(core: string): boolean {
  if (core.includes(",")) {
    return VALID_INTL_GROUPING_REGEX.test(core) || VALID_INDIAN_GROUPING_REGEX.test(core);
  }
  return VALID_NUMBER_NO_COMMA_REGEX.test(core);
}

const CURRENCY_MARKER_REGEX =
  /(?:CA\$|A\$|S\$|₹|\$|€|£|¥|\b(?:INR|USD|EUR|GBP|AED|JPY|CAD|AUD|SGD|Rs\.?)\b)/i;

/**
 * Conservative monetary token matcher for headerless PDF fallback.
 * Rejects unformatted reference integers like "987654" or years like "2026".
 */
function isStrictMonetaryToken(token: string, hasAdjacentDrCr = false): boolean {
  const trimmed = token.trim();
  if (!trimmed || !/\d/.test(trimmed)) return false;

  const hasDrCr = hasAdjacentDrCr || /\b(?:DR|CR)\b/i.test(trimmed);
  const hasCurrency = CURRENCY_MARKER_REGEX.test(trimmed);
  const hasParens = /^\(.*\)$/.test(trimmed);

  let core = trimmed
    .replace(/\b(?:DR|CR)\b/gi, "")
    .replace(/[()]/g, "")
    .replace(/(?:CA\$|A\$|S\$|₹|\$|€|£|¥|\b(?:INR|USD|EUR|GBP|AED|JPY|CAD|AUD|SGD|Rs\.?)\b)/gi, "")
    .replace(/\s+/g, "")
    .trim();

  const hasSign = core.startsWith("-") || core.startsWith("+");
  if (hasSign) {
    core = core.slice(1);
  }

  if (!isValidGroupedNumber(core)) return false;

  const hasDecimal = /\.\d{1,2}$/.test(core);
  const hasGrouping = core.includes(",");

  // Require at least one explicit monetary formatting signal so bare integer reference IDs are ignored.
  return hasDecimal || hasGrouping || hasCurrency || hasDrCr || hasParens || hasSign;
}

const REFERENCE_TOKEN_REGEX =
  /\b(?:UTR|IMPS|NEFT|RTGS|UPI|REF|CHQ|TXN)[/:\-\s]?([A-Z0-9]{5,24})\b/i;

const NOISE_LINE_REGEX =
  /^(?:page\s+\d+(?:\s+of\s+\d+)?|opening balance|closing balance|total|grand total|statement period|account number|branch|ifsc|swift|generated on|this is a computer generated|end of statement|brought forward|carried forward)/i;

function isLikelyHeaderLine(line: PdfVisualLine): HeaderMatch[] | null {
  const matches: HeaderMatch[] = [];
  for (const item of line.items) {
    const key = classifyHeaderCell(item.str);
    if (!key) continue;
    // Keep the first Date column (e.g. Txn Date over Value Date) so we don't duplicate.
    if (matches.some((m) => m.key === key)) continue;
    matches.push({
      key,
      label: item.str.trim(),
      xStart: item.x,
      xEnd: item.x + Math.max(item.width, 24),
    });
  }

  const hasDate = matches.some((m) => m.key === "date");
  const hasAmountOrDebitCredit = matches.some(
    (m) => m.key === "debit" || m.key === "credit" || m.key === "amount",
  );

  if (hasDate && hasAmountOrDebitCredit && matches.length >= 3) {
    return matches.sort((a, b) => a.xStart - b.xStart);
  }
  return null;
}

function assignItemToColumn(item: PdfPositionedItem, columns: HeaderMatch[]): number {
  const itemCenter = item.x + item.width / 2;
  let bestIdx = 0;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i];
    if (!col) continue;
    const colStart = i === 0 ? Number.NEGATIVE_INFINITY : (columns[i - 1]!.xEnd + col.xStart) / 2;
    const colEnd =
      i === columns.length - 1 ? Number.POSITIVE_INFINITY : (col.xEnd + columns[i + 1]!.xStart) / 2;

    if (itemCenter >= colStart && itemCenter <= colEnd) {
      return i;
    }

    const colCenter = (col.xStart + col.xEnd) / 2;
    const dist = Math.abs(itemCenter - colCenter);
    if (dist < bestDistance) {
      bestDistance = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function extractRowsUsingColumns(
  lines: PdfVisualLine[],
  headerIndex: number,
  columns: HeaderMatch[],
) {
  const dateColIdx = columns.findIndex((c) => c.key === "date");
  const descColIdx = columns.findIndex((c) => c.key === "description");
  const debitColIdx = columns.findIndex((c) => c.key === "debit");
  const creditColIdx = columns.findIndex((c) => c.key === "credit");
  const amountColIdx = columns.findIndex((c) => c.key === "amount");
  const refColIdx = columns.findIndex((c) => c.key === "reference");

  const extracted: string[][] = [];

  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;

    // Skip repeated table headers on subsequent pages or footer/summary lines.
    if (isLikelyHeaderLine(line)) continue;
    if (NOISE_LINE_REGEX.test(line.text)) continue;

    const cells = columns.map(() => "");
    for (const item of line.items) {
      const colIdx = assignItemToColumn(item, columns);
      cells[colIdx] = cells[colIdx] ? `${cells[colIdx]} ${item.str.trim()}` : item.str.trim();
    }

    const dateCell = dateColIdx >= 0 ? (cells[dateColIdx] ?? "").trim() : "";
    const hasDate = DATE_TOKEN_START_REGEX.test(dateCell);
    const hasNumeric =
      (debitColIdx >= 0 && Boolean(cells[debitColIdx]?.trim())) ||
      (creditColIdx >= 0 && Boolean(cells[creditColIdx]?.trim())) ||
      (amountColIdx >= 0 && Boolean(cells[amountColIdx]?.trim()));

    if (hasDate && hasNumeric) {
      // If no explicit Reference column was detected, check if narration embeds a Ref/UTR token.
      extracted.push(cells.map((c) => c.trim()));
      continue;
    }

    // Continuation line for multi-line descriptions: append text cleanly to previous row.
    if (!hasDate && !hasNumeric && extracted.length > 0 && descColIdx >= 0) {
      const continuation = cells
        .filter((cell, idx) => cell.trim() && (idx === descColIdx || idx === refColIdx))
        .join(" ")
        .trim();
      if (continuation && continuation.length <= 120) {
        const prev = extracted[extracted.length - 1];
        if (prev) {
          prev[descColIdx] = `${prev[descColIdx] ?? ""} ${continuation}`.trim();
        }
      }
    }
  }

  return extracted;
}

function extractRowsByPattern(lines: PdfVisualLine[]): {
  headers: string[];
  rows: string[][];
  hasThreeMonetaryColumns: boolean;
} {
  const extracted: {
    rawDate: string;
    descPart: string;
    reference: string;
    trailingNumbers: string[];
  }[] = [];

  for (const line of lines) {
    if (NOISE_LINE_REGEX.test(line.text)) continue;
    const dateMatch = DATE_TOKEN_START_REGEX.exec(line.text);
    if (!dateMatch) continue;

    const rawDate = dateMatch[1] ?? "";
    const remainder = line.text.slice(dateMatch[0].length).trim();
    if (!remainder) continue;

    // Scan trailing tokens right-to-left conservatively for strictly formatted monetary values only.
    const tokens = remainder.split(/\s+/);
    const trailingNumbers: string[] = [];
    let endIdx = tokens.length;

    while (endIdx > 0 && trailingNumbers.length < 3) {
      const candidate = tokens[endIdx - 1] ?? "";
      // Handle trailing "DR" / "CR" split into its own token (e.g. "1,250.00 DR" or "500 DR").
      if (
        /^(?:DR|CR)$/i.test(candidate) &&
        endIdx >= 2 &&
        isStrictMonetaryToken(tokens[endIdx - 2] ?? "", true)
      ) {
        trailingNumbers.unshift(`${tokens[endIdx - 2]} ${candidate}`);
        endIdx -= 2;
        continue;
      }
      if (isStrictMonetaryToken(candidate, false)) {
        trailingNumbers.unshift(candidate);
        endIdx -= 1;
        continue;
      }
      break;
    }

    if (trailingNumbers.length === 0) continue;

    const descPart = tokens.slice(0, endIdx).join(" ").trim();
    const refMatch = REFERENCE_TOKEN_REGEX.exec(descPart);
    const reference = refMatch ? refMatch[0].trim() : "";

    extracted.push({ rawDate, descPart, reference, trailingNumbers });
  }

  const hasThreeMonetaryColumns = extracted.some((item) => item.trailingNumbers.length >= 3);

  if (hasThreeMonetaryColumns) {
    // Preserve all 3 monetary columns so middle values (e.g., Debit/Credit) are never silently discarded.
    const rows = extracted.map(({ rawDate, descPart, reference, trailingNumbers }) => {
      if (trailingNumbers.length >= 3) {
        return [
          rawDate,
          descPart,
          reference,
          trailingNumbers[0] ?? "",
          trailingNumbers[1] ?? "",
          trailingNumbers[2] ?? "",
        ];
      }
      if (trailingNumbers.length === 2) {
        return [
          rawDate,
          descPart,
          reference,
          trailingNumbers[0] ?? "",
          "",
          trailingNumbers[1] ?? "",
        ];
      }
      return [rawDate, descPart, reference, trailingNumbers[0] ?? "", "", ""];
    });

    return {
      headers: ["Date", "Description", "Reference", "Money Col 1", "Money Col 2", "Balance"],
      rows,
      hasThreeMonetaryColumns: true,
    };
  }

  const rows = extracted.map(({ rawDate, descPart, reference, trailingNumbers }) => [
    rawDate,
    descPart,
    reference,
    trailingNumbers[0] ?? "",
    trailingNumbers.length >= 2 ? (trailingNumbers[1] ?? "") : "",
  ]);

  return {
    headers: ["Date", "Description", "Reference", "Amount", "Balance"],
    rows,
    hasThreeMonetaryColumns: false,
  };
}

/**
 * Pure PDF text extraction & table parser operating on positioned PDF.js items.
 * Detects scanned/image-based PDFs and extracts transaction tables without silent guessing.
 */
export function parsePdfPositionedItems(pages: PdfPositionedItem[][]): StatementParseResult {
  const pageCount = pages.length;
  if (pageCount === 0) {
    return {
      ok: false,
      reason: "invalid_file",
      message: "This PDF has no readable pages.",
    };
  }

  const lines = clusterItemsIntoLines(pages);
  const fullText = lines.map((line) => line.text).join("\n");
  const nonWhitespaceChars = fullText.replace(/\s+/g, "").length;
  const avgCharsPerPage = nonWhitespaceChars / pageCount;

  // Detect scanned / image-only PDFs cleanly instead of returning garbage or empty silent success.
  if (nonWhitespaceChars < 20 || (avgCharsPerPage < 15 && !DATE_TOKEN_START_REGEX.test(fullText))) {
    return {
      ok: false,
      reason: "scanned_pdf",
      message:
        "This PDF appears to be a scanned or image-based document with no selectable text. FinTrack does not perform OCR, so it cannot reliably read scanned PDFs. Please download a digital (text-based) PDF from your bank or upload a CSV/Excel export instead.",
    };
  }

  const detectedCurrency = detectExplicitCurrency(fullText);
  const warnings: string[] = [];

  // Attempt 1: Header-guided coordinate column extraction (highest accuracy for multi-column bank tables).
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const headerColumns = isLikelyHeaderLine(line);
    if (!headerColumns) continue;

    const extractedRows = extractRowsUsingColumns(lines, i, headerColumns);
    if (extractedRows.length > 0) {
      // If there's no Reference column in the PDF table, see if references appear inside descriptions.
      const hasRefCol = headerColumns.some((c) => c.key === "reference");
      const descIdx = headerColumns.findIndex((c) => c.key === "description");
      const headers = headerColumns.map((c) => c.label);
      let rows = extractedRows;

      if (!hasRefCol && descIdx >= 0) {
        const anyRef = extractedRows.some((r) => REFERENCE_TOKEN_REGEX.test(r[descIdx] ?? ""));
        if (anyRef) {
          headers.push("Reference");
          rows = extractedRows.map((r) => {
            const match = REFERENCE_TOKEN_REGEX.exec(r[descIdx] ?? "");
            return [...r, match ? match[0].trim() : ""];
          });
        }
      }

      return {
        ok: true,
        format: "pdf",
        headers,
        rows,
        pageCount,
        detectedCurrency,
        warnings,
      };
    }
  }

  // Attempt 2: Pattern-guided fallback for single-amount or irregular-header digital bank PDFs.
  const patterned = extractRowsByPattern(lines);
  if (patterned.rows.length > 0) {
    warnings.push(
      patterned.hasThreeMonetaryColumns
        ? "Table headers could not be matched automatically, and three monetary columns were detected per row. Map Money Col 1 and Money Col 2 to Debit/Credit explicitly in Step 3 (Map Columns) and verify every transaction carefully."
        : "Table columns could not be matched automatically from a header row, so rows were extracted by date and amount pattern. Please verify every transaction type and column mapping carefully.",
    );
    return {
      ok: true,
      format: "pdf",
      headers: patterned.headers,
      rows: patterned.rows,
      pageCount,
      detectedCurrency,
      warnings,
    };
  }

  return {
    ok: false,
    reason: "no_transactions_found",
    message:
      "Text was extracted from this PDF, but no transaction rows with dates and amounts were recognized. Check that the file is a bank statement, or try exporting it as CSV/Excel.",
  };
}

/** Browser-only PDF text extractor powered by Mozilla pdfjs-dist. */
export async function extractPdfStatementFile(file: File): Promise<StatementParseResult> {
  if (typeof window === "undefined") {
    return {
      ok: false,
      reason: "parse_error",
      message: "PDF extraction is only available in the browser.",
    };
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const byteError = validateStatementBytes("pdf", bytes);
    if (byteError) {
      return { ok: false, reason: "invalid_file", message: byteError };
    }

    const [pdfjs, workerModule] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);

    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

    const loadingTask = pdfjs.getDocument({
      data: bytes,
      useSystemFonts: true,
    });

    const pdf = await loadingTask.promise;
    const pages: PdfPositionedItem[][] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const items: PdfPositionedItem[] = [];

      for (const rawItem of content.items) {
        if (!("str" in rawItem) || typeof rawItem.str !== "string") continue;
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
        items.push({
          str: rawItem.str,
          x: Number(transform[4] ?? 0),
          y: Number(transform[5] ?? 0),
          width: typeof rawItem.width === "number" ? rawItem.width : 0,
        });
      }

      pages.push(items);
    }

    await pdf.cleanup();
    await loadingTask.destroy();
    return parsePdfPositionedItems(pages);
  } catch (error) {
    const name =
      typeof error === "object" && error !== null && "name" in error
        ? String((error as { name: unknown }).name)
        : "";
    const msg = error instanceof Error ? error.message : "";

    if (
      name === "PasswordException" ||
      msg.toLowerCase().includes("password") ||
      msg.toLowerCase().includes("encrypted")
    ) {
      return {
        ok: false,
        reason: "password_protected",
        message:
          "This PDF is password-protected. Please unlock or print an unprotected copy of the statement before uploading.",
      };
    }

    return {
      ok: false,
      reason: "parse_error",
      message:
        "Unable to read this PDF file. Please verify it is not corrupted or try uploading a CSV/Excel export.",
    };
  }
}

/* ---------- CSV / XLSX / XLS parsing ---------- */

function findSpreadsheetHeaderRow(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 20);
  for (let i = 0; i < limit; i += 1) {
    const row = matrix[i] ?? [];
    const matchedKeys = new Set<SemanticColumnKey>();
    for (const cell of row) {
      const key = classifyHeaderCell(cell);
      if (key) matchedKeys.add(key);
    }
    if (
      matchedKeys.has("date") &&
      (matchedKeys.has("amount") || matchedKeys.has("debit") || matchedKeys.has("credit"))
    ) {
      return i;
    }
  }
  // Fall back to first non-empty row with at least 2 populated cells.
  for (let i = 0; i < limit; i += 1) {
    const nonEmpty = (matrix[i] ?? []).filter((cell) => cell.trim().length > 0).length;
    if (nonEmpty >= 2) return i;
  }
  return 0;
}

export function parseRawMatrix(
  matrix: string[][],
  formatType: Exclude<StatementFileFormat, "pdf">,
): StatementParseResult {
  const cleaned = matrix
    .map((row) => row.map((cell) => String(cell ?? "").trim()))
    .filter((row) => row.some((cell) => cell.length > 0));

  if (cleaned.length < 2) {
    return {
      ok: false,
      reason: "no_transactions_found",
      message: "This file does not contain a header row and transaction rows.",
    };
  }

  const headerIndex = findSpreadsheetHeaderRow(cleaned);
  const rawHeaders = cleaned[headerIndex] ?? [];
  const columnCount = Math.max(
    rawHeaders.length,
    ...cleaned.slice(headerIndex + 1).map((r) => r.length),
  );

  const headers = Array.from({ length: columnCount }, (_, idx) => {
    const label = (rawHeaders[idx] ?? "").trim();
    return label || `Column ${idx + 1}`;
  });

  const rows = cleaned
    .slice(headerIndex + 1)
    .map((row) => Array.from({ length: columnCount }, (_, idx) => (row[idx] ?? "").trim()))
    .filter((row) => row.some((cell) => cell.length > 0));

  if (rows.length === 0) {
    return {
      ok: false,
      reason: "no_transactions_found",
      message: "No data rows were found below the header row.",
    };
  }

  const preambleText = cleaned
    .slice(0, headerIndex + 1)
    .flat()
    .join(" ");
  const detectedCurrency = detectExplicitCurrency(preambleText);

  return {
    ok: true,
    format: formatType,
    headers,
    rows,
    pageCount: 1,
    detectedCurrency,
    warnings: [],
  };
}

export async function parseStatementFile(file: File): Promise<StatementParseResult> {
  const fileErr = validateStatementFile(file);
  if (fileErr) {
    return { ok: false, reason: "invalid_file", message: fileErr };
  }

  const formatType = detectStatementFormat(file.name);
  if (!formatType) {
    return {
      ok: false,
      reason: "invalid_file",
      message: "Unsupported file extension.",
    };
  }

  if (formatType === "pdf") {
    return extractPdfStatementFile(file);
  }

  try {
    if (formatType === "csv") {
      const text = await file.text();
      const parsed = Papa.parse<string[]>(text, {
        header: false,
        skipEmptyLines: "greedy",
      });
      if (parsed.errors.length > 0 && parsed.data.length === 0) {
        return {
          ok: false,
          reason: "parse_error",
          message: "Unable to parse this CSV file. Please verify the file is valid CSV.",
        };
      }
      return parseRawMatrix(parsed.data, "csv");
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const byteError = validateStatementBytes(formatType, bytes);
    if (byteError) {
      return { ok: false, reason: "invalid_file", message: byteError };
    }

    const workbook = XLSX.read(bytes, { type: "array", raw: false });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return {
        ok: false,
        reason: "no_transactions_found",
        message: "This Excel workbook does not contain any worksheets.",
      };
    }
    const sheet = workbook.Sheets[firstSheetName];
    if (!sheet) {
      return {
        ok: false,
        reason: "no_transactions_found",
        message: "Unable to read the first worksheet in this Excel file.",
      };
    }
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
      header: 1,
      defval: "",
      raw: false,
    });
    return parseRawMatrix(matrix, formatType);
  } catch {
    return {
      ok: false,
      reason: "parse_error",
      message: "Unable to read this statement file. Please check the file and try again.",
    };
  }
}

/* ---------- Column Mapping ---------- */

export interface ColumnMapping {
  date: number | null;
  description: number | null;
  debit: number | null;
  credit: number | null;
  amount: number | null;
  type: number | null;
  balance: number | null;
  reference: number | null;
  currency: number | null;
  category: number | null;
  paymentMethod: number | null;
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    date: null,
    description: null,
    debit: null,
    credit: null,
    amount: null,
    type: null,
    balance: null,
    reference: null,
    currency: null,
    category: null,
    paymentMethod: null,
  };

  headers.forEach((header, index) => {
    const key = classifyHeaderCell(header);
    if (key && mapping[key] === null) {
      mapping[key] = index;
    }
  });

  // If both debit and credit are found, do not also auto-bind amount.
  if (mapping.debit !== null || mapping.credit !== null) {
    mapping.amount = null;
  }

  return mapping;
}

/* ---------- Zero-guessing Date, Amount, and Row Construction ---------- */

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function expandYear(yearStr: string): number {
  const y = Number(yearStr);
  if (yearStr.length === 2) {
    return y >= 70 ? 1900 + y : 2000 + y;
  }
  return y;
}

function buildIso(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isValidIsoDate(iso) ? iso : null;
}

export type ParsedDateResult =
  { ok: true; iso: string } | { ok: false; ambiguous: boolean; error: string };

/**
 * Parses statement dates without silently guessing ambiguous DD/MM vs MM/DD dates.
 */
export function parseStatementDate(
  raw: string,
  preference: DateFormatPreference = "auto",
): ParsedDateResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, ambiguous: false, error: "Date is missing." };
  }

  // 1. ISO YYYY-MM-DD (or YYYY/MM/DD)
  const isoMatch = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const iso = buildIso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return iso
      ? { ok: true, iso }
      : { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
  }

  // 2. Named month: "12 Nov 2026" or "12-Nov-26"
  const dmyText = /^(\d{1,2})[\s/-]+([A-Za-z]+)[\s,/-]+(\d{2,4})$/.exec(trimmed);
  if (dmyText) {
    const month = MONTHS[(dmyText[2] ?? "").toLowerCase()];
    if (month) {
      const iso = buildIso(expandYear(dmyText[3] ?? ""), month, Number(dmyText[1]));
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
    }
  }

  // 3. Named month: "Nov 12, 2026"
  const mdyText = /^([A-Za-z]+)[\s/-]+(\d{1,2}),?[\s/-]+(\d{2,4})$/.exec(trimmed);
  if (mdyText) {
    const month = MONTHS[(mdyText[1] ?? "").toLowerCase()];
    if (month) {
      const iso = buildIso(expandYear(mdyText[3] ?? ""), month, Number(mdyText[2]));
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
    }
  }

  // 4. Numeric AA/BB/YYYY, AA/BB/YY, or YY/MM/DD
  const numeric = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(trimmed);
  if (numeric) {
    const part1 = numeric[1] ?? "";
    const part2 = numeric[2] ?? "";
    const part3 = numeric[3] ?? "";
    const first = Number(part1);
    const second = Number(part2);
    const third = Number(part3);
    const isTwoDigitYear = part3.length === 2;

    if (preference === "DMY") {
      const iso = buildIso(expandYear(part3), second, first);
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid DD/MM/YYYY date "${trimmed}".` };
    }

    if (preference === "MDY") {
      const iso = buildIso(expandYear(part3), first, second);
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid MM/DD/YYYY date "${trimmed}".` };
    }

    if (preference === "YMD") {
      if (isTwoDigitYear) {
        const iso = buildIso(expandYear(part1), second, third);
        return iso
          ? { ok: true, iso }
          : { ok: false, ambiguous: false, error: `Invalid YY/MM/DD date "${trimmed}".` };
      }
      return {
        ok: false,
        ambiguous: true,
        error: `Date "${trimmed}" does not match YYYY-MM-DD — go back to Step 2 (Preview Data) to set the statement date format, or edit this date inline.`,
      };
    }

    // Auto mode with 2-digit year (AA/BB/CC): check all plausible DMY / MDY / YMD interpretations
    // and flag as ambiguous whenever more than one distinct valid calendar date is possible.
    if (isTwoDigitYear) {
      const candidates = new Set<string>();
      const asDmy = buildIso(expandYear(part3), second, first);
      const asMdy = buildIso(expandYear(part3), first, second);
      const asYmd = buildIso(expandYear(part1), second, third);
      if (asDmy) candidates.add(asDmy);
      if (asMdy) candidates.add(asMdy);
      if (asYmd) candidates.add(asYmd);

      if (candidates.size === 1) {
        return { ok: true, iso: [...candidates][0]! };
      }
      if (candidates.size > 1) {
        return {
          ok: false,
          ambiguous: true,
          error: `Ambiguous two-digit-year date "${trimmed}" — go back to Step 2 (Preview Data) to set the statement date format (DD/MM/YYYY, MM/DD/YYYY, or YYYY-MM-DD), or edit this date inline.`,
        };
      }
      return { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
    }

    // Auto mode with 4-digit year (AA/BB/YYYY): NEVER guess when both day and month are <= 12 and unequal.
    const year = expandYear(part3);
    if (first > 12) {
      const iso = buildIso(year, second, first);
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
    }
    if (second > 12) {
      const iso = buildIso(year, first, second);
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
    }
    if (first === second) {
      const iso = buildIso(year, first, second);
      return iso
        ? { ok: true, iso }
        : { ok: false, ambiguous: false, error: `Invalid calendar date "${trimmed}".` };
    }

    return {
      ok: false,
      ambiguous: true,
      error: `Ambiguous date "${trimmed}" — go back to Step 2 (Preview Data) to set the statement date format, or edit this date inline.`,
    };
  }

  // Reject any unrecognized format rather than silently guessing.
  const fallback = parseISO(trimmed);
  if (isValid(fallback) && /^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return { ok: true, iso: format(fallback, "yyyy-MM-dd") };
  }

  return {
    ok: false,
    ambiguous: false,
    error: `Unrecognized date format "${trimmed}". Enter YYYY-MM-DD.`,
  };
}

export interface ParsedAmountResult {
  amount: number;
  inferredType: TransactionType | null;
}

/**
 * Parses formatted monetary strings while preserving explicit signs or DR/CR markers.
 * Recognizes valid international (1,234.56) and Indian (1,23,456.78) thousands separators,
 * and rejects comma-decimal values (such as 45,99 or 1.250,50) rather than silently altering them.
 */
export function parseStatementAmount(raw: string): ParsedAmountResult | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "--" || trimmed === "—") return null;

  let inferredType: TransactionType | null = null;
  let cleaned = trimmed;

  if (/\bDR\b/i.test(cleaned)) {
    inferredType = "expense";
    cleaned = cleaned.replace(/\bDR\b/gi, "");
  } else if (/\bCR\b/i.test(cleaned)) {
    inferredType = "income";
    cleaned = cleaned.replace(/\bCR\b/gi, "");
  }

  // Accounting negative notation: (450.00)
  const isParenNegative = /^\s*\(.*\)\s*$/.test(cleaned);
  if (isParenNegative) {
    inferredType = "expense";
    cleaned = cleaned.replace(/[()]/g, "");
  }

  // Strip known currency symbols & ISO codes.
  cleaned = cleaned
    .replace(/(?:CA\$|A\$|S\$|₹|\$|€|£|¥|\b(?:INR|USD|EUR|GBP|AED|JPY|CAD|AUD|SGD|Rs\.?)\b)/gi, "")
    .replace(/\s+/g, "")
    .trim();

  if (cleaned.startsWith("-")) {
    inferredType = "expense";
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith("+")) {
    inferredType = "income";
    cleaned = cleaned.slice(1);
  }

  // Validate comma placement before removing thousands separators so comma-decimals (e.g. 45,99) are never multiplied by 100.
  if (!isValidGroupedNumber(cleaned)) return null;

  const normalizedNumber = cleaned.replace(/,/g, "");
  const value = Number(normalizedNumber);
  if (!Number.isFinite(value) || value <= 0) return null;

  return {
    amount: Math.round(value * 100) / 100,
    inferredType,
  };
}

function parseExplicitTypeToken(raw: string): TransactionType | null {
  const norm = raw.trim().toLowerCase();
  if (!norm) return null;
  if (["debit", "dr", "expense", "withdrawal", "outflow", "d"].includes(norm)) return "expense";
  if (["credit", "cr", "income", "deposit", "inflow", "c"].includes(norm)) return "income";
  return null;
}

function sanitizeTextCell(raw: string, maxLength: number): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/^[=+@]+/, "") // Strip spreadsheet formula prefixes on text fields
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export type DuplicateKind = "none" | "existing" | "within_file";

export interface ReviewableImportRow {
  rowId: string;
  sourceRowNumber: number;
  date: string;
  rawDate: string;
  description: string;
  amount: number | null;
  rawAmount: string;
  type: TransactionType | "";
  currency: CurrencyCode | "";
  category: string;
  paymentMethod: string;
  status: "Completed" | "Pending";
  balance: string;
  reference: string;
  notes: string;
  selected: boolean;
  duplicateKind: DuplicateKind;
  errors: string[];
}

export function buildDuplicateFingerprint(parts: {
  date: string;
  type: string;
  amount: number;
  currency: string;
  description: string;
}): string {
  const normDesc = parts.description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${parts.date}|${parts.type}|${parts.amount.toFixed(2)}|${parts.currency}|${normDesc}`;
}

export function buildReferenceFingerprint(parts: {
  date: string;
  amount: number;
  currency: string;
  reference: string;
}): string | null {
  const normRef = parts.reference.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (normRef.length < 5) return null;
  return `ref|${parts.date}|${parts.amount.toFixed(2)}|${parts.currency}|${normRef}`;
}

/** Validates a single review row against all database constraints without guessing missing values. */
export function validateReviewRow(row: ReviewableImportRow): string[] {
  const errors: string[] = [];

  if (!row.date || !isValidIsoDate(row.date)) {
    errors.push(
      row.rawDate
        ? `Confirm a valid YYYY-MM-DD date (raw: "${row.rawDate}").`
        : "Enter a valid transaction date.",
    );
  }
  if (!row.type) {
    errors.push("Select Income or Expense.");
  }
  if (!row.currency) {
    errors.push("Select the transaction currency.");
  }
  if (row.amount === null || !Number.isFinite(row.amount) || row.amount <= 0) {
    errors.push("Enter a valid positive amount.");
  }

  if (errors.length === 0 && row.type && row.currency && row.amount !== null) {
    const check = validateTransaction({
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      type: row.type,
      category: row.category,
      date: row.date,
      paymentMethod: row.paymentMethod,
      status: row.status,
      notes: row.notes,
    });
    if (!check.ok) {
      errors.push(...Object.values(check.errors).filter((msg): msg is string => Boolean(msg)));
    }
  } else {
    // Still report description / category / payment method issues upfront so user can fix all at once.
    if (row.description.trim().length < 2) {
      errors.push("Description must be at least 2 characters.");
    }
    if (row.type && !categoriesFor(row.type).includes(row.category)) {
      errors.push("Choose a category matching the transaction type.");
    }
    if (!row.paymentMethod.trim()) {
      errors.push("Choose a payment method.");
    }
  }

  return errors;
}

/** Flags duplicates against existing user transactions and earlier rows in the same file. */
export function applyValidationAndDuplicates(
  rows: ReviewableImportRow[],
  existingTransactions: Transaction[],
  preserveSelection = false,
): ReviewableImportRow[] {
  const existingFingerprints = new Set<string>();
  const existingRefFingerprints = new Set<string>();

  for (const tx of existingTransactions) {
    existingFingerprints.add(
      buildDuplicateFingerprint({
        date: tx.date,
        type: tx.type,
        amount: tx.amount,
        currency: tx.currency,
        description: tx.description,
      }),
    );
    const refMatch = REFERENCE_TOKEN_REGEX.exec(tx.notes);
    if (refMatch) {
      const refFp = buildReferenceFingerprint({
        date: tx.date,
        amount: tx.amount,
        currency: tx.currency,
        reference: refMatch[0],
      });
      if (refFp) existingRefFingerprints.add(refFp);
    }
  }

  const seenInFile = new Set<string>();
  const seenRefsInFile = new Set<string>();

  return rows.map((row) => {
    const errors = validateReviewRow(row);
    let duplicateKind: DuplicateKind = "none";

    if (row.date && row.type && row.currency && row.amount !== null && row.description.trim()) {
      const fp = buildDuplicateFingerprint({
        date: row.date,
        type: row.type,
        amount: row.amount,
        currency: row.currency,
        description: row.description,
      });
      const refFp = row.reference
        ? buildReferenceFingerprint({
            date: row.date,
            amount: row.amount,
            currency: row.currency,
            reference: row.reference,
          })
        : null;

      if (existingFingerprints.has(fp) || (refFp && existingRefFingerprints.has(refFp))) {
        duplicateKind = "existing";
      } else if (seenInFile.has(fp) || (refFp && seenRefsInFile.has(refFp))) {
        duplicateKind = "within_file";
      }

      seenInFile.add(fp);
      if (refFp) seenRefsInFile.add(refFp);
    }

    const isValidRow = errors.length === 0;
    const selected = preserveSelection
      ? isValidRow && row.selected
      : isValidRow && duplicateKind === "none";

    return {
      ...row,
      errors,
      duplicateKind,
      selected,
    };
  });
}

/** Converts mapped table rows into reviewable import rows with zero silent guessing. */
export function buildReviewRows(options: {
  rawRows: string[][];
  mapping: ColumnMapping;
  statementCurrency: CurrencyCode | "";
  dateFormat: DateFormatPreference;
  defaultPaymentMethod: string;
  existingTransactions: Transaction[];
}): ReviewableImportRow[] {
  const {
    rawRows,
    mapping,
    statementCurrency,
    dateFormat,
    defaultPaymentMethod,
    existingTransactions,
  } = options;

  const built: ReviewableImportRow[] = rawRows.map((cells, idx) => {
    const cell = (colIdx: number | null) => (colIdx !== null ? (cells[colIdx] ?? "").trim() : "");

    const rawDate = cell(mapping.date);
    const parsedDate = parseStatementDate(rawDate, dateFormat);

    const description = sanitizeTextCell(cell(mapping.description), 80);
    const reference = sanitizeTextCell(cell(mapping.reference), 60);
    const balance = cell(mapping.balance);

    const rawDebit = cell(mapping.debit);
    const rawCredit = cell(mapping.credit);
    const rawAmount = cell(mapping.amount);
    const rawType = cell(mapping.type);

    let amount: number | null = null;
    let type: TransactionType | "" = "";
    const extraErrors: string[] = [];

    const isNonEmptyNonZero = (raw: string) => {
      const t = raw.trim();
      return Boolean(t) && !/^(?:-|--|—|0+(?:[.,]0+)?)$/.test(t);
    };

    if (mapping.debit !== null || mapping.credit !== null) {
      const debitVal = parseStatementAmount(rawDebit);
      const creditVal = parseStatementAmount(rawCredit);
      if (debitVal && creditVal) {
        extraErrors.push("Row contains both debit and credit values — review required.");
      } else if (debitVal) {
        amount = debitVal.amount;
        type = "expense";
      } else if (creditVal) {
        amount = creditVal.amount;
        type = "income";
      } else if (isNonEmptyNonZero(rawDebit)) {
        extraErrors.push(
          `Unrecognized debit amount "${rawDebit}" — review and enter a standard decimal amount (e.g. 45.99).`,
        );
      } else if (isNonEmptyNonZero(rawCredit)) {
        extraErrors.push(
          `Unrecognized credit amount "${rawCredit}" — review and enter a standard decimal amount (e.g. 45.99).`,
        );
      }
    } else if (mapping.amount !== null) {
      const parsedAmt = parseStatementAmount(rawAmount);
      if (parsedAmt) {
        amount = parsedAmt.amount;
        const explicitType = parseExplicitTypeToken(rawType);
        type = explicitType ?? parsedAmt.inferredType ?? "";
      } else if (isNonEmptyNonZero(rawAmount)) {
        extraErrors.push(
          `Unrecognized amount "${rawAmount}" — review and enter a standard decimal amount (e.g. 45.99).`,
        );
      }
    }

    const rowCurrencyRaw = cell(mapping.currency).toUpperCase();
    const currency: CurrencyCode | "" = isCurrencyCode(rowCurrencyRaw)
      ? rowCurrencyRaw
      : statementCurrency;

    const rawCategory = cell(mapping.category);
    const category =
      type && categoriesFor(type).includes(rawCategory)
        ? rawCategory
        : type === "income"
          ? "Other Income"
          : type === "expense"
            ? "Others"
            : "";

    const rawPaymentMethod = cell(mapping.paymentMethod);
    const paymentMethod = rawPaymentMethod || defaultPaymentMethod;

    const noteParts: string[] = [];
    if (reference) noteParts.push(`Ref: ${reference}`);
    if (balance) noteParts.push(`Bal: ${balance}`);
    const notes = noteParts.join(" · ").slice(0, 300);

    const row: ReviewableImportRow = {
      rowId: `row-${idx + 1}`,
      sourceRowNumber: idx + 1,
      date: parsedDate.ok ? parsedDate.iso : "",
      rawDate,
      description,
      amount,
      rawAmount: rawDebit || rawCredit || rawAmount,
      type,
      currency,
      category,
      paymentMethod,
      status: "Completed",
      balance,
      reference,
      notes,
      selected: false,
      duplicateKind: "none",
      errors: extraErrors,
    };

    if (!parsedDate.ok) {
      row.errors.push(parsedDate.error);
    }

    return row;
  });

  const validated = applyValidationAndDuplicates(built, existingTransactions, false);

  // Preserve any pre-detected row-specific errors (like dual debit+credit or ambiguous date messages).
  return validated.map((row, idx) => {
    const preErrors = built[idx]?.errors ?? [];
    if (preErrors.length === 0) return row;
    const merged = [...new Set([...preErrors, ...row.errors])];
    return {
      ...row,
      errors: merged,
      selected: false,
    };
  });
}

/** Converts a validated review row into a TransactionInput payload ready for Supabase insert. */
export function reviewRowToTransactionInput(row: ReviewableImportRow): TransactionInput | null {
  if (!row.type || !row.currency || row.amount === null) return null;
  const result = validateTransaction({
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    type: row.type,
    category: row.category,
    date: row.date,
    paymentMethod: row.paymentMethod,
    status: row.status,
    notes: row.notes,
  });
  return result.ok ? result.data : null;
}
