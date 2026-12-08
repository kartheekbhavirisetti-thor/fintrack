import { createFileRoute } from "@tanstack/react-router";
import { format, parseISO, startOfMonth, subMonths } from "date-fns";
import {
  AlertCircle,
  BarChart3,
  Calculator,
  CalendarClock,
  Percent,
  Plus,
  ReceiptText,
  RefreshCw,
  TrendingUp,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { categoryColor } from "@/components/fintrack/category-badge";
import {
  AXIS_TICK,
  ChartCard,
  ChartTooltip,
  EXPENSE_COLOR,
  GRID_STROKE,
  INCOME_COLOR,
} from "@/components/fintrack/chart-card";
import { CurrencySwitcher, MultiCurrencyBreakdown } from "@/components/fintrack/currency-selector";
import { DateRangeSelector } from "@/components/fintrack/date-range-selector";
import { IncomeExpenseChart } from "@/components/fintrack/income-expense-chart";
import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import { EmptyState, LoadingState } from "@/components/fintrack/states";
import { SummaryCard } from "@/components/fintrack/summary-card";
import { TransactionModal } from "@/components/fintrack/transaction-modal";
import { usePreferences, useTransactions } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  buildSeries,
  capRange,
  categoryBreakdown,
  DEFAULT_RANGE,
  filterByCurrency,
  filterByRange,
  formatCompactMoney,
  formatMoney,
  formatRange,
  getRange,
  getTodayISO,
  getTransactionCurrencies,
  granularityFor,
  isRangeId,
  isValidIsoDate,
  savingsRate,
  summarize,
  summarizeByCurrency,
  toISO,
  weekdayPattern,
  type CurrencyCode,
  type DateRange,
  type RangeId,
} from "@/lib/finance";
import { pageHead } from "@/lib/seo";

interface AnalyticsSearch {
  range?: RangeId;
  from?: string;
  to?: string;
}

export const Route = createFileRoute("/analytics")({
  validateSearch: (search: Record<string, unknown>): AnalyticsSearch => {
    const result: AnalyticsSearch = {};
    const range = search["range"];
    const from = search["from"];
    const to = search["to"];
    if (isRangeId(range)) result.range = range;
    if (typeof from === "string" && isValidIsoDate(from)) result.from = from;
    if (typeof to === "string" && isValidIsoDate(to)) result.to = to;
    return result;
  },
  head: () =>
    pageHead(
      "Analytics",
      "Income and expense trends, category spending and savings rate analysis in FinTrack.",
    ),
  component: AnalyticsPage,
});

const LEGEND_STYLE = { fontSize: 12, paddingTop: 8 } as const;

function AnalyticsPage() {
  const { range = DEFAULT_RANGE, from, to } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { transactions, isLoading, error, refetch } = useTransactions();
  const { currency: preferredCurrency } = usePreferences();

  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const currencies = useMemo(
    () => getTransactionCurrencies(transactions, preferredCurrency),
    [transactions, preferredCurrency],
  );

  const activeCurrency: CurrencyCode =
    selectedCurrency && currencies.includes(selectedCurrency)
      ? selectedCurrency
      : (currencies[0] ?? preferredCurrency);

  const today = getTodayISO();
  const hasCustomRange = Boolean(from || to);

  const data = useMemo(() => {
    const presetShown = capRange(getRange(range, today), today);
    let shown: DateRange;
    if (from || to) {
      const start = from ?? presetShown.start;
      const end = to ?? today;
      shown = start <= end ? { start, end } : { start: end, end: start };
    } else {
      shown = presetShown;
    }

    const rangeAllCurrencies = filterByRange(transactions, shown);
    const currencySummaries = summarizeByCurrency(rangeAllCurrencies, preferredCurrency);

    const scoped = filterByCurrency(transactions, activeCurrency);
    const current = filterByRange(scoped, shown);
    const totals = summarize(current);
    const days = Math.max(
      1,
      Math.round((parseISO(shown.end).getTime() - parseISO(shown.start).getTime()) / 86_400_000) +
        1,
    );

    const sixMonths: DateRange = {
      start: toISO(startOfMonth(subMonths(parseISO(today), 5))),
      end: today,
    };
    const monthly = buildSeries(scoped, sixMonths, "month");
    const trend = buildSeries(scoped, shown, granularityFor(shown));
    const categories = categoryBreakdown(current);
    const weekdays = weekdayPattern(scoped, shown);

    return {
      shown,
      currencySummaries,
      totals,
      averageTransaction: totals.count > 0 ? (totals.income + totals.expenses) / totals.count : 0,
      dailySpend: totals.expenses / days,
      trend,
      hasIncomeTrend: trend.some((p) => p.income > 0),
      hasExpenseTrend: trend.some((p) => p.expenses > 0),
      hasWeekdayActivity: weekdays.some((w) => w.average > 0),
      hasMonthlyActivity: monthly.some((m) => m.income > 0 || m.expenses > 0),
      categories,
      weekdays,
      monthly,
      rates: monthly.map((m) => ({
        label: m.label,
        rate: Number(savingsRate(m.income, m.expenses).toFixed(1)),
      })),
      sixMonthsLabel: `${format(parseISO(sixMonths.start), "MMM yyyy")} – ${format(parseISO(sixMonths.end), "MMM yyyy")}`,
    };
  }, [transactions, range, from, to, today, activeCurrency, preferredCurrency]);

  const rangeLabel = formatRange(data.shown);
  const formatActive = (amount: number) => formatMoney(amount, activeCurrency);
  const formatActiveCompact = (amount: number) => formatCompactMoney(amount, activeCurrency);
  const isEmptyAccount = !isLoading && !error && transactions.length === 0;

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Understand how your income and spending change over time."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CurrencySwitcher
              currencies={currencies}
              value={activeCurrency}
              onChange={setSelectedCurrency}
            />
            <DateRangeSelector
              value={range}
              onChange={(next) =>
                void navigate({ to: ".", search: { range: next }, replace: true })
              }
            />
          </div>
        }
      />

      <SectionCard contentClassName="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Custom date range:</span>
          <label htmlFor="analytics-from">From</label>
          <Input
            id="analytics-from"
            type="date"
            value={from ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              void navigate({
                to: ".",
                search: (prev) => ({
                  ...(prev.range ? { range: prev.range } : {}),
                  ...(prev.to ? { to: prev.to } : {}),
                  ...(isValidIsoDate(value) ? { from: value } : {}),
                }),
                replace: true,
              });
            }}
            aria-label="Analytics start date"
            className="h-8 w-36 text-xs"
          />
          <label htmlFor="analytics-to">To</label>
          <Input
            id="analytics-to"
            type="date"
            value={to ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              void navigate({
                to: ".",
                search: (prev) => ({
                  ...(prev.range ? { range: prev.range } : {}),
                  ...(prev.from ? { from: prev.from } : {}),
                  ...(isValidIsoDate(value) ? { to: value } : {}),
                }),
                replace: true,
              });
            }}
            aria-label="Analytics end date"
            className="h-8 w-36 text-xs"
          />
          {hasCustomRange && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => void navigate({ to: ".", search: { range }, replace: true })}
            >
              <X />
              Reset dates
            </Button>
          )}
        </div>
        <span className="text-xs text-muted-foreground">Showing {rangeLabel}</span>
      </SectionCard>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{error}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            className="shrink-0"
          >
            <RefreshCw />
            Try again
          </Button>
        </div>
      )}

      {isEmptyAccount ? (
        <SectionCard>
          <EmptyState
            icon={BarChart3}
            title="No analytics data yet"
            description="Record your first income or expense transaction to unlock monthly comparisons, category spending, and trend charts."
            action={
              <Button onClick={() => setModalOpen(true)}>
                <Plus />
                Add your first transaction
              </Button>
            }
          />
        </SectionCard>
      ) : (
        <>
          {isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="rounded-lg border bg-card p-5 shadow-card">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="mt-4 h-7 w-28" />
                  <Skeleton className="mt-3 h-3 w-32" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard
                title={`Average transaction (${activeCurrency})`}
                value={formatActive(Math.round(data.averageTransaction * 100) / 100)}
                icon={Calculator}
                hint={`Across ${data.totals.count} ${data.totals.count === 1 ? "transaction" : "transactions"}`}
              />
              <SummaryCard
                title="Savings rate"
                value={`${savingsRate(data.totals.income, data.totals.expenses).toFixed(1)}%`}
                icon={Percent}
                hint={
                  data.totals.income > 0
                    ? `Net ${formatActive(data.totals.net)}`
                    : "No income in this range"
                }
              />
              <SummaryCard
                title={`Average daily spending (${activeCurrency})`}
                value={formatActive(Math.round(data.dailySpend * 100) / 100)}
                icon={CalendarClock}
                hint={rangeLabel}
              />
              <SummaryCard
                title="Transactions"
                value={String(data.totals.count)}
                icon={ReceiptText}
                hint={`${activeCurrency} · ${rangeLabel}`}
              />
            </div>
          )}

          <MultiCurrencyBreakdown
            summaries={data.currencySummaries}
            activeCurrency={activeCurrency}
            onSelectCurrency={setSelectedCurrency}
            title={`Period totals by currency (${rangeLabel})`}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title={`Monthly income & expenses (${activeCurrency})`}
              description={data.sixMonthsLabel}
            >
              {isLoading ? (
                <LoadingState label="Loading monthly comparison" />
              ) : (
                <IncomeExpenseChart data={data.monthly} currency={activeCurrency} />
              )}
            </ChartCard>

            <ChartCard
              title={`Category-wise spending (${activeCurrency})`}
              description={rangeLabel}
            >
              {isLoading ? (
                <LoadingState label="Loading category spending" />
              ) : data.categories.length === 0 ? (
                <EmptyState
                  icon={BarChart3}
                  title="No category spending in this range"
                  description="Expense categories for the selected dates will appear here."
                  className="h-full py-0"
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.categories}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid stroke={GRID_STROKE} horizontal={false} />
                    <XAxis
                      type="number"
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={formatActiveCompact}
                    />
                    <YAxis
                      type="category"
                      dataKey="category"
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      width={104}
                    />
                    <Tooltip
                      content={<ChartTooltip currency={activeCurrency} />}
                      cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                    />
                    <Bar dataKey="amount" name="Spending" radius={[0, 3, 3, 0]} maxBarSize={18}>
                      {data.categories.map((item) => (
                        <Cell key={item.category} fill={categoryColor(item.category)} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title={`Spending trend over time (${activeCurrency})`}
              description={rangeLabel}
            >
              {isLoading ? (
                <LoadingState label="Loading spending trend" />
              ) : !data.hasExpenseTrend ? (
                <EmptyState
                  icon={TrendingUp}
                  title="No expenses in this range"
                  description="Expense trends over time will appear here once recorded."
                  className="h-full py-0"
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={formatActiveCompact}
                    />
                    <Tooltip content={<ChartTooltip currency={activeCurrency} />} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={LEGEND_STYLE} />
                    <Area
                      type="monotone"
                      dataKey="expenses"
                      name="Expenses"
                      stroke={EXPENSE_COLOR}
                      strokeWidth={2}
                      fill={EXPENSE_COLOR}
                      fillOpacity={0.16}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title={`Income trend over time (${activeCurrency})`}
              description={rangeLabel}
            >
              {isLoading ? (
                <LoadingState label="Loading income trend" />
              ) : !data.hasIncomeTrend ? (
                <EmptyState
                  icon={TrendingUp}
                  title="No income in this range"
                  description="Income trends over time will appear here once recorded."
                  className="h-full py-0"
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={formatActiveCompact}
                    />
                    <Tooltip content={<ChartTooltip currency={activeCurrency} />} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={LEGEND_STYLE} />
                    <Area
                      type="monotone"
                      dataKey="income"
                      name="Income"
                      stroke={INCOME_COLOR}
                      strokeWidth={2}
                      fill={INCOME_COLOR}
                      fillOpacity={0.12}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title={`Daily spending patterns (${activeCurrency})`}
              description="Average spending by day of the week"
            >
              {isLoading ? (
                <LoadingState label="Loading daily patterns" />
              ) : !data.hasWeekdayActivity ? (
                <EmptyState
                  icon={CalendarClock}
                  title="No daily spending pattern yet"
                  description="Average spending by weekday will appear once expenses are added."
                  className="h-full py-0"
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.weekdays} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                    <XAxis dataKey="day" tick={AXIS_TICK} tickLine={false} axisLine={false} />
                    <YAxis
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={formatActiveCompact}
                    />
                    <Tooltip
                      content={<ChartTooltip currency={activeCurrency} />}
                      cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                    />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={LEGEND_STYLE} />
                    <Bar
                      dataKey="average"
                      name="Average spending"
                      fill={INCOME_COLOR}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title={`Savings rate (${activeCurrency})`}
              description={`Share of income kept each month, ${data.sixMonthsLabel}`}
            >
              {isLoading ? (
                <LoadingState label="Loading savings rate" />
              ) : !data.hasMonthlyActivity ? (
                <EmptyState
                  icon={Percent}
                  title="No monthly savings data yet"
                  description="Add income and expenses to track your monthly savings rate."
                  className="h-full py-0"
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.rates} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                    <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} />
                    <YAxis
                      tick={AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                      tickFormatter={(value: number) => `${value}%`}
                    />
                    <Tooltip content={<ChartTooltip format="percent" />} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={LEGEND_STYLE} />
                    <Line
                      type="monotone"
                      dataKey="rate"
                      name="Savings rate"
                      stroke={INCOME_COLOR}
                      strokeWidth={2}
                      dot={{ r: 3, fill: INCOME_COLOR }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </>
      )}

      <TransactionModal open={modalOpen} onOpenChange={setModalOpen} />
    </>
  );
}
