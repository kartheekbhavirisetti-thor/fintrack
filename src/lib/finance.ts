import {
  addDays,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subYears,
} from "date-fns";
import { z } from "zod";

/** Legacy demo reference date retained only for not-yet-migrated demo previews (Phase 4). */
export const DEMO_TODAY = "2026-11-26";

/** Returns the actual current calendar date in YYYY-MM-DD format. */
export function getTodayISO(now: Date = new Date()): string {
  return format(now, "yyyy-MM-dd");
}

/* ---------- Currency ---------- */

export const CURRENCY_CODES = [
  "INR",
  "USD",
  "EUR",
  "GBP",
  "AED",
  "JPY",
  "CAD",
  "AUD",
  "SGD",
] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];
export const DEFAULT_CURRENCY: CurrencyCode = "INR";

export const CURRENCIES: Record<CurrencyCode, { name: string; symbol: string; locale: string }> = {
  INR: { name: "Indian Rupee", symbol: "₹", locale: "en-IN" },
  USD: { name: "US Dollar", symbol: "$", locale: "en-US" },
  EUR: { name: "Euro", symbol: "€", locale: "en-IE" },
  GBP: { name: "British Pound", symbol: "£", locale: "en-GB" },
  AED: { name: "UAE Dirham", symbol: "AED", locale: "en-AE" },
  JPY: { name: "Japanese Yen", symbol: "¥", locale: "en-US" },
  CAD: { name: "Canadian Dollar", symbol: "CA$", locale: "en-US" },
  AUD: { name: "Australian Dollar", symbol: "A$", locale: "en-US" },
  SGD: { name: "Singapore Dollar", symbol: "S$", locale: "en-US" },
};

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === "string" && (CURRENCY_CODES as readonly string[]).includes(value);
}

export function formatMoney(amount: number, currency: CurrencyCode) {
  return new Intl.NumberFormat(CURRENCIES[currency].locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

export function formatCompactMoney(amount: number, currency: CurrencyCode) {
  return new Intl.NumberFormat(CURRENCIES[currency].locale, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
}

/* ---------- Transactions ---------- */

export const EXPENSE_CATEGORIES = [
  "Food",
  "Shopping",
  "Transportation",
  "Housing",
  "Entertainment",
  "Utilities",
  "Others",
] as const;
export const INCOME_CATEGORIES = ["Salary", "Freelance", "Investments", "Other Income"] as const;
export const PAYMENT_METHODS = [
  "UPI",
  "Debit Card",
  "Credit Card",
  "Bank Transfer",
  "Cash",
  "Net Banking",
] as const;
export const TRANSACTION_STATUSES = ["Completed", "Pending"] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type TransactionType = "income" | "expense";
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export interface Transaction {
  id: string;
  description: string;
  amount: number;
  currency: CurrencyCode;
  type: TransactionType;
  category: string;
  date: string; // yyyy-MM-dd
  paymentMethod: string;
  status: TransactionStatus;
  notes: string;
  importId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** True only for unsaved preview rows (always false for Supabase-persisted records). */
  unsaved: boolean;
}

export function categoriesFor(type: TransactionType): readonly string[] {
  return type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

/** Validates that a YYYY-MM-DD string represents an actual calendar date. */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseISO(value);
  return isValid(parsed) && format(parsed, "yyyy-MM-dd") === value;
}

/** Validates at most 2 decimal places to match PostgreSQL numeric(14, 2). */
function hasAtMostTwoDecimals(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

export const transactionSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(2, "Enter a description of at least 2 characters")
      .max(80, "Keep the description under 80 characters"),
    amount: z
      .number({ error: "Enter a valid amount" })
      .finite("Enter a valid amount")
      .positive("Amount must be greater than zero")
      .max(1_000_000_000, "Amount must be 1,000,000,000 or less")
      .refine(hasAtMostTwoDecimals, "Enter up to 2 decimal places"),
    currency: z.enum(CURRENCY_CODES, { error: "Choose a currency" }),
    type: z.enum(["income", "expense"], { error: "Choose a transaction type" }),
    category: z
      .string()
      .trim()
      .min(1, "Choose a category")
      .max(60, "Category must be 60 characters or fewer"),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date")
      .refine(isValidIsoDate, "Choose a valid calendar date"),
    paymentMethod: z
      .string()
      .trim()
      .min(1, "Choose a payment method")
      .max(60, "Payment method must be 60 characters or fewer"),
    status: z.enum(TRANSACTION_STATUSES, { error: "Choose a status" }).default("Completed"),
    notes: z.string().max(300, "Keep notes under 300 characters").default(""),
  })
  .refine((value) => categoriesFor(value.type).includes(value.category), {
    path: ["category"],
    message: "Choose a category that matches the transaction type",
  });

export type TransactionInput = z.infer<typeof transactionSchema>;
export type TransactionField = keyof TransactionInput;

export type ValidationResult =
  | { ok: true; data: TransactionInput }
  | { ok: false; errors: Partial<Record<TransactionField, string>> };

export function validateTransaction(input: unknown): ValidationResult {
  const parsed = transactionSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: Partial<Record<TransactionField, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in errors)) {
      errors[field as TransactionField] = issue.message;
    }
  }
  return { ok: false, errors };
}

/* ---------- Date ranges ---------- */

export const RANGE_OPTIONS = [
  { id: "this-week", label: "This Week" },
  { id: "this-month", label: "This Month" },
  { id: "last-month", label: "Last Month" },
  { id: "last-3-months", label: "Last 3 Months" },
  { id: "this-year", label: "This Year" },
] as const;
export type RangeId = (typeof RANGE_OPTIONS)[number]["id"];
export const DEFAULT_RANGE: RangeId = "this-month";

export interface DateRange {
  start: string;
  end: string;
}

export function isRangeId(value: unknown): value is RangeId {
  return RANGE_OPTIONS.some((option) => option.id === value);
}

/** Shared validateSearch for pages whose only URL state is the date range. */
export function parseRangeSearch(search: Record<string, unknown>): { range?: RangeId } {
  const range = search["range"];
  return isRangeId(range) ? { range } : {};
}

export const toISO = (date: Date) => format(date, "yyyy-MM-dd");

export function getRange(id: RangeId, today: string = getTodayISO()): DateRange {
  const t = parseISO(today);
  switch (id) {
    case "this-week":
      return {
        start: toISO(startOfWeek(t, { weekStartsOn: 1 })),
        end: toISO(endOfWeek(t, { weekStartsOn: 1 })),
      };
    case "this-month":
      return { start: toISO(startOfMonth(t)), end: toISO(endOfMonth(t)) };
    case "last-month": {
      const m = subMonths(t, 1);
      return { start: toISO(startOfMonth(m)), end: toISO(endOfMonth(m)) };
    }
    case "last-3-months":
      return { start: toISO(startOfMonth(subMonths(t, 2))), end: toISO(endOfMonth(t)) };
    case "this-year":
      return { start: toISO(startOfYear(t)), end: toISO(endOfYear(t)) };
  }
}

/** Stops a range at today so periods still in progress are not padded with empty days. */
export function capRange(range: DateRange, today: string = getTodayISO()): DateRange {
  return range.start <= today && range.end > today ? { start: range.start, end: today } : range;
}

/** The comparable period before a range: the same days one week, month, quarter or year earlier. */
export function previousRange(id: RangeId, today: string = getTodayISO()): DateRange {
  const { start, end } = capRange(getRange(id, today), today);
  const s = parseISO(start);
  const e = parseISO(end);
  switch (id) {
    case "this-week":
      return { start: toISO(subDays(s, 7)), end: toISO(subDays(e, 7)) };
    case "this-month":
      return { start: toISO(subMonths(s, 1)), end: toISO(subMonths(e, 1)) };
    case "last-month":
      return { start: toISO(subMonths(s, 1)), end: toISO(endOfMonth(subMonths(s, 1))) };
    case "last-3-months":
      return { start: toISO(subMonths(s, 3)), end: toISO(subMonths(e, 3)) };
    case "this-year":
      return { start: toISO(subYears(s, 1)), end: toISO(subYears(e, 1)) };
  }
}

export function formatRange(range: DateRange) {
  return `${format(parseISO(range.start), "d MMM yyyy")} – ${format(parseISO(range.end), "d MMM yyyy")}`;
}

export function formatDate(date: string) {
  return format(parseISO(date), "d MMM yyyy");
}

/* ---------- Currency-safe grouping & calculations ---------- */

export function filterByRange(transactions: Transaction[], range: DateRange) {
  return transactions.filter((t) => t.date >= range.start && t.date <= range.end);
}

export function filterByCurrency(transactions: Transaction[], currency: CurrencyCode) {
  return transactions.filter((t) => t.currency === currency);
}

/**
 * Groups transactions strictly by their currency code so amounts in different
 * currencies are never summed together without exchange-rate conversion.
 */
export function groupTransactionsByCurrency(
  transactions: Transaction[],
): Map<CurrencyCode, Transaction[]> {
  const groups = new Map<CurrencyCode, Transaction[]>();
  for (const t of transactions) {
    const existing = groups.get(t.currency);
    if (existing) {
      existing.push(t);
    } else {
      groups.set(t.currency, [t]);
    }
  }
  return groups;
}

/**
 * Returns distinct currencies present in a list of transactions, prioritizing
 * the user's preferred currency first, then currencies with the most entries.
 */
export function getTransactionCurrencies(
  transactions: Transaction[],
  preferredCurrency?: CurrencyCode,
): CurrencyCode[] {
  const counts = new Map<CurrencyCode, number>();
  for (const t of transactions) {
    counts.set(t.currency, (counts.get(t.currency) ?? 0) + 1);
  }
  return [...counts.keys()].sort((a, b) => {
    if (preferredCurrency) {
      if (a === preferredCurrency && b !== preferredCurrency) return -1;
      if (b === preferredCurrency && a !== preferredCurrency) return 1;
    }
    const diff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

export interface Summary {
  income: number;
  expenses: number;
  net: number;
  count: number;
}

export interface CurrencySummary extends Summary {
  currency: CurrencyCode;
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Summarizes transactions that share a single currency.
 * When mixing currencies across records, use `summarizeByCurrency()` instead.
 */
export function summarize(transactions: Transaction[]): Summary {
  let income = 0;
  let expenses = 0;
  for (const t of transactions) {
    if (t.type === "income") income += t.amount;
    else expenses += t.amount;
  }
  const roundedIncome = roundCents(income);
  const roundedExpenses = roundCents(expenses);
  return {
    income: roundedIncome,
    expenses: roundedExpenses,
    net: roundCents(roundedIncome - roundedExpenses),
    count: transactions.length,
  };
}

/** Calculates income, expenses, net, and count strictly grouped by currency. */
export function summarizeByCurrency(
  transactions: Transaction[],
  preferredCurrency?: CurrencyCode,
): CurrencySummary[] {
  const grouped = groupTransactionsByCurrency(transactions);
  const currencies = getTransactionCurrencies(transactions, preferredCurrency);
  return currencies.map((currency) => ({
    currency,
    ...summarize(grouped.get(currency) ?? []),
  }));
}

export function balanceAt(transactions: Transaction[], date: string, openingBalance: number) {
  return roundCents(openingBalance + summarize(transactions.filter((t) => t.date <= date)).net);
}

/** Percentage change, or null when there is nothing to compare against. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Share of income kept, as a percentage. Zero when there is no income. */
export function savingsRate(income: number, expenses: number) {
  return income > 0 ? ((income - expenses) / income) * 100 : 0;
}

export interface CategoryTotal {
  category: string;
  amount: number;
  share: number;
}

export function categoryBreakdown(transactions: Transaction[]): CategoryTotal[] {
  const totals = new Map<string, number>();
  let total = 0;
  for (const t of transactions) {
    if (t.type !== "expense") continue;
    totals.set(t.category, roundCents((totals.get(t.category) ?? 0) + t.amount));
    total = roundCents(total + t.amount);
  }
  return [...totals.entries()]
    .map(([category, amount]) => ({
      category,
      amount,
      share: total > 0 ? (amount / total) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

export type Granularity = "day" | "week" | "month";

export interface SeriesPoint {
  key: string;
  label: string;
  income: number;
  expenses: number;
}

export function granularityFor(range: DateRange): Granularity {
  const days = differenceInCalendarDays(parseISO(range.end), parseISO(range.start)) + 1;
  if (days <= 31) return "day";
  if (days <= 100) return "week";
  return "month";
}

export function buildSeries(
  transactions: Transaction[],
  range: DateRange,
  granularity: Granularity,
): SeriesPoint[] {
  const start = parseISO(range.start);
  const end = parseISO(range.end);
  const spansYears = range.start.slice(0, 4) !== range.end.slice(0, 4);
  const weekStart = (d: Date) => startOfWeek(d, { weekStartsOn: 1 });
  const keyOf = (d: Date) =>
    granularity === "day"
      ? toISO(d)
      : granularity === "week"
        ? toISO(weekStart(d))
        : format(d, "yyyy-MM");
  const labelOf = (d: Date) =>
    granularity === "month"
      ? format(d, spansYears ? "MMM yy" : "MMM")
      : format(granularity === "week" ? weekStart(d) : d, "d MMM");

  const points = new Map<string, SeriesPoint>();
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const key = keyOf(d);
    if (!points.has(key)) points.set(key, { key, label: labelOf(d), income: 0, expenses: 0 });
  }
  for (const t of transactions) {
    if (t.date < range.start || t.date > range.end) continue;
    const point = points.get(keyOf(parseISO(t.date)));
    if (!point) continue;
    if (t.type === "income") point.income = roundCents(point.income + t.amount);
    else point.expenses = roundCents(point.expenses + t.amount);
  }
  return [...points.values()];
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Average spending for each day of the week across a range. */
export function weekdayPattern(transactions: Transaction[], range: DateRange) {
  const totals = [0, 0, 0, 0, 0, 0, 0];
  const occurrences = [0, 0, 0, 0, 0, 0, 0];
  const index = (d: Date) => (d.getDay() + 6) % 7;
  const end = parseISO(range.end);
  for (let d = parseISO(range.start); d <= end; d = addDays(d, 1)) {
    const i = index(d);
    occurrences[i] = (occurrences[i] ?? 0) + 1;
  }
  for (const t of transactions) {
    if (t.type !== "expense" || t.date < range.start || t.date > range.end) continue;
    const i = index(parseISO(t.date));
    totals[i] = roundCents((totals[i] ?? 0) + t.amount);
  }
  return WEEKDAYS.map((day, i) => {
    const count = occurrences[i] ?? 0;
    return { day, average: count > 0 ? roundCents((totals[i] ?? 0) / count) : 0 };
  });
}

/* ---------- Budgets and goals ---------- */

export interface Budget {
  id: string;
  category: string;
  limit: number;
  createdAt?: string;
  updatedAt?: string;
}

export type BudgetStatus = "normal" | "approaching" | "exceeded";

/** A budget is approaching its limit from this share of the limit upwards. */
export const BUDGET_WARNING_RATIO = 0.8;

export function budgetStatus(spent: number, limit: number): BudgetStatus {
  if (limit <= 0) return spent > 0 ? "exceeded" : "normal";
  const ratio = spent / limit;
  if (ratio > 1) return "exceeded";
  if (ratio >= BUDGET_WARNING_RATIO) return "approaching";
  return "normal";
}

export const budgetSchema = z.object({
  category: z
    .string()
    .trim()
    .min(1, "Choose a category")
    .max(60, "Category must be 60 characters or fewer")
    .refine(
      (value) => (EXPENSE_CATEGORIES as readonly string[]).includes(value),
      "Choose a valid spending category",
    ),
  limit: z
    .number({ error: "Enter a valid monthly limit" })
    .finite("Enter a valid monthly limit")
    .positive("Monthly limit must be greater than zero")
    .max(1_000_000_000, "Monthly limit must be 1,000,000,000 or less")
    .refine(hasAtMostTwoDecimals, "Enter up to 2 decimal places"),
});

export type BudgetInput = z.infer<typeof budgetSchema>;
export type BudgetField = keyof BudgetInput;

export type BudgetValidationResult =
  { ok: true; data: BudgetInput } | { ok: false; errors: Partial<Record<BudgetField, string>> };

export function validateBudget(input: unknown): BudgetValidationResult {
  const parsed = budgetSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: Partial<Record<BudgetField, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in errors)) {
      errors[field as BudgetField] = issue.message;
    }
  }
  return { ok: false, errors };
}

/** Validates a YYYY-MM calendar month key. */
export function isValidMonthKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}$/.test(value)) return false;
  return isValidIsoDate(`${value}-01`);
}

/** Returns the current calendar month key (YYYY-MM). */
export function getCurrentMonthKey(today: string = getTodayISO()): string {
  return today.slice(0, 7);
}

/** Returns the start and end ISO dates for a YYYY-MM calendar month. */
export function getMonthRange(monthKey: string): DateRange {
  const start = parseISO(`${monthKey}-01`);
  return {
    start: toISO(startOfMonth(start)),
    end: toISO(endOfMonth(start)),
  };
}

/** Shifts a YYYY-MM month key by delta months (e.g. -1 or +1). */
export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const base = parseISO(`${monthKey}-01`);
  const shifted =
    deltaMonths < 0 ? subMonths(base, Math.abs(deltaMonths)) : subMonths(base, -deltaMonths);
  return format(shifted, "yyyy-MM");
}

export interface BudgetProgressItem extends Budget {
  spent: number;
  remaining: number;
  percent: number;
  status: BudgetStatus;
}

export interface OtherCurrencyExpenseGroup {
  currency: CurrencyCode;
  totalSpent: number;
  count: number;
  categories: CategoryTotal[];
}

export interface BudgetProgressSummary {
  items: BudgetProgressItem[];
  totalBudget: number;
  totalSpent: number;
  totalRemaining: number;
  overallPercent: number;
  overallStatus: BudgetStatus;
  otherCurrencyExpenses: OtherCurrencyExpenseGroup[];
}

/**
 * Calculates live budget progress strictly from expense transactions matching the selected
 * calendar month and budget currency. Expenses in other currencies are returned separately
 * grouped by currency so different currencies are never added together.
 */
export function calculateBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  monthKey: string,
  budgetCurrency: CurrencyCode,
): BudgetProgressSummary {
  const range = getMonthRange(monthKey);
  const monthExpenses = filterByRange(transactions, range).filter((t) => t.type === "expense");

  const sameCurrencyExpenses = filterByCurrency(monthExpenses, budgetCurrency);
  const spentByCategory = new Map(
    categoryBreakdown(sameCurrencyExpenses).map((item) => [item.category, item.amount]),
  );

  const items: BudgetProgressItem[] = budgets.map((budget) => {
    const spent = roundCents(spentByCategory.get(budget.category) ?? 0);
    const remaining = roundCents(budget.limit - spent);
    const percent = budget.limit > 0 ? (spent / budget.limit) * 100 : 0;
    return {
      ...budget,
      spent,
      remaining,
      percent,
      status: budgetStatus(spent, budget.limit),
    };
  });

  const totalBudget = roundCents(items.reduce((sum, item) => sum + item.limit, 0));
  const totalSpent = roundCents(items.reduce((sum, item) => sum + item.spent, 0));
  const totalRemaining = roundCents(totalBudget - totalSpent);
  const overallPercent = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;

  const otherExpenses = monthExpenses.filter((t) => t.currency !== budgetCurrency);
  const otherGrouped = groupTransactionsByCurrency(otherExpenses);
  const otherCurrencies = getTransactionCurrencies(otherExpenses);
  const otherCurrencyExpenses: OtherCurrencyExpenseGroup[] = otherCurrencies.map((code) => {
    const list = otherGrouped.get(code) ?? [];
    const total = roundCents(list.reduce((sum, t) => sum + t.amount, 0));
    return {
      currency: code,
      totalSpent: total,
      count: list.length,
      categories: categoryBreakdown(list),
    };
  });

  return {
    items,
    totalBudget,
    totalSpent,
    totalRemaining,
    overallPercent,
    overallStatus: budgetStatus(totalSpent, totalBudget),
    otherCurrencyExpenses,
  };
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  current: number;
  targetDate: string;
  createdAt?: string;
  updatedAt?: string;
}

export const goalBaseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter a goal name of at least 2 characters")
    .max(60, "Keep the goal name under 60 characters"),
  target: z
    .number({ error: "Enter a valid target amount" })
    .finite("Enter a valid target amount")
    .positive("Target amount must be greater than zero")
    .max(1_000_000_000, "Target amount must be 1,000,000,000 or less")
    .refine(hasAtMostTwoDecimals, "Enter up to 2 decimal places"),
  current: z
    .number({ error: "Enter a valid current amount" })
    .finite("Enter a valid current amount")
    .min(0, "Current saved amount cannot be negative")
    .max(1_000_000_000, "Current saved amount must be 1,000,000,000 or less")
    .refine(hasAtMostTwoDecimals, "Enter up to 2 decimal places"),
  targetDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid target date")
    .refine(isValidIsoDate, "Choose a valid calendar date"),
});

export type GoalInput = z.infer<typeof goalBaseSchema>;
export type GoalField = keyof GoalInput;

export type GoalValidationResult =
  { ok: true; data: GoalInput } | { ok: false; errors: Partial<Record<GoalField, string>> };

export function validateGoal(
  input: unknown,
  options?: { allowPastTargetDate?: boolean; today?: string },
): GoalValidationResult {
  const parsed = goalBaseSchema.safeParse(input);
  const errors: Partial<Record<GoalField, string>> = {};

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === "string" && !(field in errors)) {
        errors[field as GoalField] = issue.message;
      }
    }
    return { ok: false, errors };
  }

  const today = options?.today ?? getTodayISO();
  if (!options?.allowPastTargetDate && parsed.data.targetDate < today) {
    return {
      ok: false,
      errors: { targetDate: "Choose today or a future target date" },
    };
  }

  return { ok: true, data: parsed.data };
}

/** Whole-number progress towards a target, kept between 0 and 100. */
export function progressPercent(current: number, target: number) {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((current / target) * 100)));
}

export interface GoalSummary {
  totalSaved: number;
  totalTarget: number;
  totalRemaining: number;
  overallPercent: number;
  completedCount: number;
}

export function calculateGoalSummary(goals: Goal[]): GoalSummary {
  const totalSaved = roundCents(goals.reduce((sum, goal) => sum + goal.current, 0));
  const totalTarget = roundCents(goals.reduce((sum, goal) => sum + goal.target, 0));
  const totalRemaining = roundCents(Math.max(0, totalTarget - totalSaved));
  const completedCount = goals.filter(
    (goal) => goal.target > 0 && goal.current >= goal.target,
  ).length;
  return {
    totalSaved,
    totalTarget,
    totalRemaining,
    overallPercent: progressPercent(totalSaved, totalTarget),
    completedCount,
  };
}
