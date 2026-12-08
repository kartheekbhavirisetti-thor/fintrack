import { createFileRoute, Link } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  Calendar,
  PiggyBank,
  Plus,
  RefreshCw,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { ChartCard } from "@/components/fintrack/chart-card";
import { CurrencySwitcher, MultiCurrencyBreakdown } from "@/components/fintrack/currency-selector";
import { DateRangeSelector } from "@/components/fintrack/date-range-selector";
import { ExpenseDonut } from "@/components/fintrack/expense-donut";
import { IncomeExpenseChart } from "@/components/fintrack/income-expense-chart";
import { InsightCard } from "@/components/fintrack/insight-card";
import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import { LoadingState } from "@/components/fintrack/states";
import { SummaryCard } from "@/components/fintrack/summary-card";
import {
  DeleteTransactionDialog,
  TransactionDetailDialog,
} from "@/components/fintrack/transaction-detail-dialog";
import { TransactionModal } from "@/components/fintrack/transaction-modal";
import { TransactionTable } from "@/components/fintrack/transaction-table";
import { useBudgets, usePreferences, useTransactions } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  balanceAt,
  buildSeries,
  calculateBudgetProgress,
  capRange,
  categoryBreakdown,
  DEFAULT_RANGE,
  filterByCurrency,
  filterByRange,
  formatMoney,
  formatRange,
  getCurrentMonthKey,
  getRange,
  getTodayISO,
  getTransactionCurrencies,
  parseRangeSearch,
  percentChange,
  previousRange,
  savingsRate,
  summarize,
  summarizeByCurrency,
  type CurrencyCode,
  type Granularity,
  type RangeId,
  type Transaction,
  type TransactionType,
} from "@/lib/finance";
import { pageHead } from "@/lib/seo";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  validateSearch: parseRangeSearch,
  head: () =>
    pageHead("Dashboard", "An overview of your balance, income, expenses and savings in FinTrack."),
  component: DashboardPage,
});

const CHART_GRANULARITY: Record<RangeId, Granularity> = {
  "this-week": "day",
  "this-month": "week",
  "last-month": "week",
  "last-3-months": "month",
  "this-year": "month",
};

function DashboardPage() {
  const { range = DEFAULT_RANGE } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { displayName, profile } = useAuth();
  const { transactions, isLoading, error, refetch } = useTransactions();
  const { budgets } = useBudgets();
  const { currency: preferredCurrency } = usePreferences();

  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode | null>(null);
  const [modalType, setModalType] = useState<TransactionType | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [viewingTx, setViewingTx] = useState<Transaction | null>(null);
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);

  const currencies = useMemo(
    () => getTransactionCurrencies(transactions, preferredCurrency),
    [transactions, preferredCurrency],
  );

  const activeCurrency: CurrencyCode =
    selectedCurrency && currencies.includes(selectedCurrency)
      ? selectedCurrency
      : (currencies[0] ?? preferredCurrency);

  const today = getTodayISO();

  const data = useMemo(() => {
    const full = getRange(range, today);
    const shown = capRange(full, today);

    // Multi-currency breakdown for the selected range (never mixes currencies).
    const rangeAllCurrencies = filterByRange(transactions, full);
    const currencySummaries = summarizeByCurrency(rangeAllCurrencies, preferredCurrency);

    // Active-currency slice for charts and KPI cards.
    const scoped = filterByCurrency(transactions, activeCurrency);
    const current = filterByRange(scoped, full);
    const previous = filterByRange(scoped, previousRange(range, today));
    const now = summarize(current);
    const before = summarize(previous);
    const breakdown = categoryBreakdown(current);

    // Monthly spending summary using actual current and previous calendar months.
    const thisMonthRange = getRange("this-month", today);
    const lastMonthRange = getRange("last-month", today);
    const thisMonthSummary = summarize(filterByRange(scoped, thisMonthRange));
    const lastMonthSummary = summarize(filterByRange(scoped, lastMonthRange));
    const thisMonthLabel = format(parseISO(today), "MMMM yyyy");

    const openingBalance =
      profile && profile.currency === activeCurrency ? Number(profile.opening_balance ?? 0) : 0;

    // Live budget status when viewing the user's account currency.
    const tightestBudget =
      activeCurrency === preferredCurrency && budgets.length > 0
        ? (calculateBudgetProgress(
            budgets,
            transactions,
            getCurrentMonthKey(today),
            preferredCurrency,
          )
            .items.slice()
            .sort((a, b) => b.percent - a.percent)[0] ?? null)
        : null;

    return {
      shown,
      currencySummaries,
      now,
      before,
      breakdown,
      thisMonthSummary,
      lastMonthSummary,
      thisMonthLabel,
      tightestBudget,
      balance: balanceAt(scoped, full.end, openingBalance),
      series: buildSeries(scoped, shown, CHART_GRANULARITY[range]),
      recent: transactions.slice(0, 6),
    };
  }, [transactions, budgets, range, today, activeCurrency, preferredCurrency, profile]);

  const { now, before, breakdown, thisMonthSummary, lastMonthSummary } = data;
  const formatActive = (amount: number) => formatMoney(amount, activeCurrency);
  const rate = savingsRate(now.income, now.expenses);
  const spendingChange = percentChange(now.expenses, before.expenses);
  const monthlySpendChange = percentChange(thisMonthSummary.expenses, lastMonthSummary.expenses);
  const top = breakdown[0];
  const firstName = displayName.trim().split(/\s+/)[0];
  const isEmptyAccount = !isLoading && !error && transactions.length === 0;

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : "Welcome to FinTrack"}
        description="Here's an overview of your real-time financial activity."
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

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="rounded-lg border bg-card p-5 shadow-card">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-4 h-7 w-32" />
              <Skeleton className="mt-3 h-3 w-28" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            title={`Net Balance (${activeCurrency})`}
            value={formatActive(data.balance)}
            icon={Wallet}
            hint={`As of ${formatRange(data.shown).split(" – ")[1] ?? ""}`}
          />
          <SummaryCard
            title="Total Income"
            value={formatActive(now.income)}
            icon={Banknote}
            trend={percentChange(now.income, before.income)}
            hint={now.count === 0 ? "No income recorded yet" : undefined}
          />
          <SummaryCard
            title="Total Expenses"
            value={formatActive(now.expenses)}
            icon={TrendingDown}
            trend={spendingChange}
            upIsGood={false}
            hint={now.count === 0 ? "No expenses recorded yet" : undefined}
          />
          <SummaryCard
            title="Monthly Spending"
            value={formatActive(thisMonthSummary.expenses)}
            icon={Calendar}
            trend={monthlySpendChange}
            upIsGood={false}
            hint={data.thisMonthLabel}
          />
        </div>
      )}

      <MultiCurrencyBreakdown
        summaries={data.currencySummaries}
        activeCurrency={activeCurrency}
        onSelectCurrency={setSelectedCurrency}
        title={`Period totals by currency (${formatRange(data.shown)})`}
      />

      <SectionCard contentClassName="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Quick actions</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Record activity or bring in a bank statement.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setModalType("income")}>
            <Plus />
            Add Income
          </Button>
          <Button variant="outline" onClick={() => setModalType("expense")}>
            <Plus />
            Add Expense
          </Button>
          <Button asChild variant="outline">
            <Link to="/import">
              <Upload />
              Import Statement
            </Link>
          </Button>
        </div>
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-5">
        <ChartCard
          title={`Income vs Expenses (${activeCurrency})`}
          description={formatRange(data.shown)}
          className="xl:col-span-3"
          height={300}
        >
          {isLoading ? (
            <LoadingState height={300} label="Loading income vs expenses chart" />
          ) : (
            <IncomeExpenseChart data={data.series} currency={activeCurrency} />
          )}
        </ChartCard>
        <ChartCard
          title={`Category-wise Expense Breakdown (${activeCurrency})`}
          description="Share of spending by category"
          className="xl:col-span-2"
          height={300}
        >
          {isLoading ? (
            <LoadingState height={300} label="Loading expense breakdown chart" />
          ) : (
            <ExpenseDonut data={breakdown} currency={activeCurrency} />
          )}
        </ChartCard>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            Monthly summary &amp; financial insights ({activeCurrency})
          </h3>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <InsightCard
            icon={ShoppingBag}
            label="Highest spending category"
            value={top ? top.category : "No spending"}
            description={
              top
                ? `${formatActive(top.amount)}, ${top.share.toFixed(0)}% of spending in this period.`
                : "No expenses recorded in this period."
            }
          />
          <InsightCard
            icon={spendingChange !== null && spendingChange > 0 ? TrendingUp : TrendingDown}
            label="Spending trend"
            value={
              spendingChange === null
                ? "No comparison"
                : `${spendingChange > 0 ? "+" : ""}${spendingChange.toFixed(1)}%`
            }
            description={
              spendingChange === null
                ? "No earlier period data to compare against."
                : `Spending is ${spendingChange > 0 ? "up" : "down"} against the previous period.`
            }
            tone={spendingChange === null ? "neutral" : spendingChange > 0 ? "warning" : "positive"}
          />
          <InsightCard
            icon={PiggyBank}
            label="Savings rate"
            value={`${rate.toFixed(1)}%`}
            description={
              now.income > 0
                ? `${formatActive(now.net)} net saved from ${formatActive(now.income)} income.`
                : "No income recorded in this period."
            }
            tone={rate >= 20 ? "positive" : rate >= 0 ? "neutral" : "danger"}
          />
          {data.tightestBudget ? (
            <InsightCard
              icon={AlertTriangle}
              label="Budget status"
              value={data.tightestBudget.category}
              description={
                data.tightestBudget.status === "exceeded"
                  ? `${formatActive(Math.abs(data.tightestBudget.remaining))} over this month's ${formatActive(data.tightestBudget.limit)} limit.`
                  : data.tightestBudget.status === "approaching"
                    ? `${Math.round(data.tightestBudget.percent)}% of this month's ${formatActive(data.tightestBudget.limit)} limit used.`
                    : `All ${budgets.length} monthly budgets are on track (${Math.round(data.tightestBudget.percent)}% highest).`
              }
              tone={
                data.tightestBudget.status === "exceeded"
                  ? "danger"
                  : data.tightestBudget.status === "approaching"
                    ? "warning"
                    : "positive"
              }
            />
          ) : (
            <InsightCard
              icon={Calendar}
              label={`${data.thisMonthLabel} summary`}
              value={formatActive(thisMonthSummary.expenses)}
              description={
                thisMonthSummary.count > 0
                  ? `${thisMonthSummary.count} ${thisMonthSummary.count === 1 ? "entry" : "entries"} · Income ${formatActive(thisMonthSummary.income)} · Net ${formatActive(thisMonthSummary.net)}.`
                  : "No transactions recorded this month yet."
              }
              tone={
                thisMonthSummary.count === 0
                  ? "neutral"
                  : thisMonthSummary.net >= 0
                    ? "positive"
                    : "warning"
              }
            />
          )}
        </div>
      </section>

      <SectionCard
        title="Recent transactions"
        description="Your latest activity across all currencies"
        contentClassName="px-0 pb-1 pt-3"
        action={
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="text-primary-strong hover:text-primary-strong"
          >
            <Link to="/transactions">
              View All
              <ArrowRight />
            </Link>
          </Button>
        }
      >
        <TransactionTable
          transactions={data.recent}
          loading={isLoading}
          emptyTitle={isEmptyAccount ? "No transactions yet" : "No recent transactions"}
          emptyDescription="Add your first income or expense to see your balance, charts, and spending insights come alive."
          emptyAction={
            <Button onClick={() => setModalType("expense")}>
              <Plus />
              Add your first transaction
            </Button>
          }
          onView={setViewingTx}
          onEdit={setEditingTx}
          onDelete={setDeletingTx}
        />
      </SectionCard>

      <TransactionModal
        open={modalType !== null}
        onOpenChange={(open) => !open && setModalType(null)}
        defaultType={modalType ?? "expense"}
      />

      <TransactionModal
        open={editingTx !== null}
        onOpenChange={(open) => !open && setEditingTx(null)}
        transaction={editingTx}
      />

      <TransactionDetailDialog
        transaction={viewingTx}
        open={viewingTx !== null}
        onOpenChange={(open) => !open && setViewingTx(null)}
        onEdit={(tx) => setEditingTx(tx)}
        onDelete={(tx) => setDeletingTx(tx)}
      />

      <DeleteTransactionDialog
        transaction={deletingTx}
        open={deletingTx !== null}
        onOpenChange={(open) => !open && setDeletingTx(null)}
      />
    </>
  );
}
