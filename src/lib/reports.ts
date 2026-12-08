import { addMonths, format, parseISO, startOfMonth } from "date-fns";
import Papa from "papaparse";

import { exportCsvNatively, isNativePlatform } from "@/lib/capacitor";
import {
  filterByCurrency,
  filterByRange,
  getTodayISO,
  savingsRate,
  summarize,
  type CategoryTotal,
  type CurrencyCode,
  type DateRange,
  type SeriesPoint,
  type Summary,
  type Transaction,
} from "@/lib/finance";

export interface MonthlyReportRow {
  monthKey: string; // yyyy-MM
  label: string; // e.g. "Dec 2026"
  shortLabel: string; // e.g. "Dec" or "Dec 26"
  income: number;
  expenses: number;
  net: number;
  savingsRate: number | null;
  incomeCount: number;
  expenseCount: number;
  transactionCount: number;
}

export interface CategoryReportRow extends CategoryTotal {
  count: number;
  average: number;
}

export interface FinancialReport {
  currency: CurrencyCode;
  range: DateRange;
  summary: Summary;
  savingsRate: number;
  monthly: MonthlyReportRow[];
  categories: CategoryReportRow[];
  transactions: Transaction[];
  hasActivity: boolean;
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeRange(range: DateRange): DateRange {
  return range.start <= range.end ? range : { start: range.end, end: range.start };
}

/**
 * Builds chronological monthly income and expense rows strictly for a single currency
 * and date range. Never combines amounts from different currencies.
 */
export function buildMonthlyReport(
  transactions: Transaction[],
  range: DateRange,
  currency: CurrencyCode,
): MonthlyReportRow[] {
  const safeRange = normalizeRange(range);
  const scoped = filterByRange(filterByCurrency(transactions, currency), safeRange);

  const startMonth = startOfMonth(parseISO(safeRange.start));
  const endMonth = startOfMonth(parseISO(safeRange.end));
  const spansYears = safeRange.start.slice(0, 4) !== safeRange.end.slice(0, 4);

  const buckets = new Map<string, MonthlyReportRow>();
  for (let cursor = startMonth; cursor <= endMonth; cursor = addMonths(cursor, 1)) {
    const monthKey = format(cursor, "yyyy-MM");
    buckets.set(monthKey, {
      monthKey,
      label: format(cursor, "MMM yyyy"),
      shortLabel: format(cursor, spansYears ? "MMM yy" : "MMM"),
      income: 0,
      expenses: 0,
      net: 0,
      savingsRate: null,
      incomeCount: 0,
      expenseCount: 0,
      transactionCount: 0,
    });
  }

  for (const tx of scoped) {
    const monthKey = tx.date.slice(0, 7);
    const row = buckets.get(monthKey);
    if (!row) continue;

    if (tx.type === "income") {
      row.income = roundCents(row.income + tx.amount);
      row.incomeCount += 1;
    } else {
      row.expenses = roundCents(row.expenses + tx.amount);
      row.expenseCount += 1;
    }
    row.transactionCount += 1;
  }

  return [...buckets.values()].map((row) => {
    const net = roundCents(row.income - row.expenses);
    return {
      ...row,
      net,
      savingsRate: row.income > 0 ? roundCents(savingsRate(row.income, row.expenses)) : null,
    };
  });
}

/**
 * Builds category-wise expense totals, shares (%), transaction counts, and averages
 * strictly for a single currency and date range.
 */
export function buildCategoryReport(
  transactions: Transaction[],
  range: DateRange,
  currency: CurrencyCode,
): CategoryReportRow[] {
  const safeRange = normalizeRange(range);
  const expenses = filterByRange(filterByCurrency(transactions, currency), safeRange).filter(
    (tx) => tx.type === "expense",
  );

  const totals = new Map<string, { amount: number; count: number }>();
  let totalExpenses = 0;

  for (const tx of expenses) {
    const prev = totals.get(tx.category) ?? { amount: 0, count: 0 };
    totals.set(tx.category, {
      amount: roundCents(prev.amount + tx.amount),
      count: prev.count + 1,
    });
    totalExpenses = roundCents(totalExpenses + tx.amount);
  }

  return [...totals.entries()]
    .map(([category, stats]) => ({
      category,
      amount: stats.amount,
      count: stats.count,
      share: totalExpenses > 0 ? (stats.amount / totalExpenses) * 100 : 0,
      average: stats.count > 0 ? roundCents(stats.amount / stats.count) : 0,
    }))
    .sort((a, b) =>
      b.amount !== a.amount ? b.amount - a.amount : a.category.localeCompare(b.category),
    );
}

/** Converts monthly report rows into the chart series shape expected by IncomeExpenseChart. */
export function monthlyRowsToSeries(rows: MonthlyReportRow[]): SeriesPoint[] {
  return rows.map((row) => ({
    key: row.monthKey,
    label: row.shortLabel,
    income: row.income,
    expenses: row.expenses,
  }));
}

/** Builds a complete single-currency financial report for the selected date range. */
export function buildFinancialReport(
  transactions: Transaction[],
  range: DateRange,
  currency: CurrencyCode,
): FinancialReport {
  const safeRange = normalizeRange(range);
  const scoped = filterByRange(filterByCurrency(transactions, currency), safeRange).sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id.localeCompare(b.id),
  );
  const summary = summarize(scoped);
  const monthly = buildMonthlyReport(transactions, safeRange, currency);
  const categories = buildCategoryReport(transactions, safeRange, currency);

  return {
    currency,
    range: safeRange,
    summary,
    savingsRate: roundCents(savingsRate(summary.income, summary.expenses)),
    monthly,
    categories,
    transactions: scoped,
    hasActivity: scoped.length > 0,
  };
}

const FORMULA_TRIGGER_PATTERN = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV injection) in untrusted text cells
 * by prefixing a single quote when a cell starts with =, +, -, @, tab, or carriage return
 * (including after leading whitespace). Also strips NUL bytes.
 */
export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }

  const cleaned = value.replace(/\0/g, "");
  if (FORMULA_TRIGGER_PATTERN.test(cleaned) || FORMULA_TRIGGER_PATTERN.test(cleaned.trimStart())) {
    return `'${cleaned}`;
  }
  return cleaned;
}

function formatCsvAmount(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "0.00";
}

function sanitizeRow(cells: readonly (string | number | boolean | null | undefined)[]): string[] {
  return cells.map((cell) => sanitizeCsvCell(cell));
}

/**
 * Generates an RFC-4180, formula-injection-safe CSV document for a single-currency report,
 * including summary totals, monthly breakdown, category breakdown, and detailed transactions.
 */
export function buildReportCsv(
  report: FinancialReport,
  options?: { generatedOn?: string },
): string {
  const generatedOn = options?.generatedOn ?? getTodayISO();
  const rows: string[][] = [];

  rows.push(sanitizeRow(["FinTrack Financial Report"]));
  rows.push(sanitizeRow(["Currency", report.currency]));
  rows.push(sanitizeRow(["Start Date", report.range.start]));
  rows.push(sanitizeRow(["End Date", report.range.end]));
  rows.push(sanitizeRow(["Generated On", generatedOn]));
  rows.push([]);

  rows.push(sanitizeRow(["Summary"]));
  rows.push(sanitizeRow(["Metric", "Value", "Currency"]));
  rows.push(["Total Income", formatCsvAmount(report.summary.income), report.currency]);
  rows.push(["Total Expenses", formatCsvAmount(report.summary.expenses), report.currency]);
  rows.push(["Net Balance", formatCsvAmount(report.summary.net), report.currency]);
  rows.push(["Savings Rate (%)", formatCsvAmount(report.savingsRate), ""]);
  rows.push(["Transactions", String(report.summary.count), ""]);
  rows.push([]);

  rows.push(sanitizeRow(["Monthly Income vs Expense"]));
  rows.push(
    sanitizeRow([
      "Month",
      "Month Key",
      "Currency",
      "Income",
      "Expenses",
      "Net Balance",
      "Savings Rate (%)",
      "Income Count",
      "Expense Count",
      "Total Transactions",
    ]),
  );
  for (const row of report.monthly) {
    rows.push([
      sanitizeCsvCell(row.label),
      sanitizeCsvCell(row.monthKey),
      report.currency,
      formatCsvAmount(row.income),
      formatCsvAmount(row.expenses),
      formatCsvAmount(row.net),
      row.savingsRate !== null ? formatCsvAmount(row.savingsRate) : "N/A",
      String(row.incomeCount),
      String(row.expenseCount),
      String(row.transactionCount),
    ]);
  }
  rows.push([]);

  rows.push(sanitizeRow(["Category-wise Expense Breakdown"]));
  rows.push(
    sanitizeRow([
      "Category",
      "Currency",
      "Transactions",
      "Total Spent",
      "Share (%)",
      "Average Amount",
    ]),
  );
  for (const category of report.categories) {
    rows.push([
      sanitizeCsvCell(category.category),
      report.currency,
      String(category.count),
      formatCsvAmount(category.amount),
      formatCsvAmount(category.share),
      formatCsvAmount(category.average),
    ]);
  }
  rows.push([]);

  rows.push(sanitizeRow(["Transactions"]));
  rows.push(
    sanitizeRow([
      "Date",
      "Type",
      "Category",
      "Description",
      "Payment Method",
      "Status",
      "Amount",
      "Currency",
      "Notes",
    ]),
  );
  for (const tx of report.transactions) {
    rows.push([
      sanitizeCsvCell(tx.date),
      sanitizeCsvCell(tx.type),
      sanitizeCsvCell(tx.category),
      sanitizeCsvCell(tx.description),
      sanitizeCsvCell(tx.paymentMethod),
      sanitizeCsvCell(tx.status),
      formatCsvAmount(tx.amount),
      report.currency,
      sanitizeCsvCell(tx.notes),
    ]);
  }

  return Papa.unparse(rows, { newline: "\r\n" });
}

export function buildReportFilename(currency: CurrencyCode, range: DateRange): string {
  const safeRange = normalizeRange(range);
  const start = safeRange.start.replace(/[^0-9-]/g, "");
  const end = safeRange.end.replace(/[^0-9-]/g, "");
  return `fintrack-report-${currency}-${start}-to-${end}.csv`;
}

/** Triggers a client-side CSV download for the provided financial report in web browsers. */
export function downloadReportCsv(report: FinancialReport): void {
  const csv = buildReportCsv(report);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = buildReportFilename(report.currency, report.range);
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

export interface ExportReportCsvResult {
  filename: string;
  mode: "web" | "native";
  cancelled: boolean;
}

/**
 * Exports a financial report CSV using the native Android cache + Share sheet inside Capacitor,
 * and falls back to the standard browser blob download on web.
 */
export async function exportReportCsv(report: FinancialReport): Promise<ExportReportCsvResult> {
  const filename = buildReportFilename(report.currency, report.range);

  if (isNativePlatform()) {
    const csv = buildReportCsv(report);
    const outcome = await exportCsvNatively(filename, csv);
    return {
      filename,
      mode: "native",
      cancelled: outcome === "cancelled",
    };
  }

  downloadReportCsv(report);
  return {
    filename,
    mode: "web",
    cancelled: false,
  };
}
