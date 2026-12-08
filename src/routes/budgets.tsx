import { createFileRoute } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Plus,
  ReceiptText,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";

import { BudgetCard, ProgressBar } from "@/components/fintrack/budget-card";
import { BudgetDialog, DeleteBudgetDialog } from "@/components/fintrack/budget-dialog";
import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import { EmptyState } from "@/components/fintrack/states";
import { SummaryCard } from "@/components/fintrack/summary-card";
import { useBudgets, usePreferences, useTransactions } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  calculateBudgetProgress,
  CURRENCIES,
  EXPENSE_CATEGORIES,
  formatMoney,
  getCurrentMonthKey,
  isValidMonthKey,
  shiftMonthKey,
  type Budget,
} from "@/lib/finance";
import { pageHead } from "@/lib/seo";

interface BudgetsSearch {
  month?: string;
}

export const Route = createFileRoute("/budgets")({
  validateSearch: (search: Record<string, unknown>): BudgetsSearch => {
    const month = search["month"];
    return isValidMonthKey(month) ? { month } : {};
  },
  head: () =>
    pageHead(
      "Budgets",
      "Set monthly category budgets and track spending against them in FinTrack.",
    ),
  component: BudgetsPage,
});

function BudgetsPage() {
  const { month } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { currency } = usePreferences();
  const {
    budgets,
    isLoading: budgetsLoading,
    error: budgetsError,
    refetch: refetchBudgets,
  } = useBudgets();
  const {
    transactions,
    isLoading: txLoading,
    error: txError,
    refetch: refetchTransactions,
  } = useTransactions();

  const [createOpen, setCreateOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [deletingBudget, setDeletingBudget] = useState<Budget | null>(null);

  const currentMonthKey = getCurrentMonthKey();
  const selectedMonth = month ?? currentMonthKey;
  const isCurrentMonth = selectedMonth === currentMonthKey;
  const monthLabel = format(parseISO(`${selectedMonth}-01`), "MMMM yyyy");

  const summary = useMemo(
    () => calculateBudgetProgress(budgets, transactions, selectedMonth, currency),
    [budgets, transactions, selectedMonth, currency],
  );

  const availableCategories = useMemo(
    () => EXPENSE_CATEGORIES.filter((category) => !budgets.some((b) => b.category === category)),
    [budgets],
  );

  const isLoading = budgetsLoading || txLoading;
  const combinedError = budgetsError ?? txError;
  const formatActive = (value: number) => formatMoney(value, currency);

  const goToMonth = (nextMonth: string) => {
    void navigate({
      to: ".",
      search: nextMonth === currentMonthKey ? {} : { month: nextMonth },
      replace: true,
    });
  };

  return (
    <>
      <PageHeader
        title="Budgets"
        description={`Monthly spending limits by category (${currency}) · ${monthLabel}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Select budget month"
              className="inline-flex items-center rounded-md border bg-card"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 rounded-r-none"
                aria-label="Previous month"
                onClick={() => goToMonth(shiftMonthKey(selectedMonth, -1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="min-w-32 px-2 text-center text-sm font-medium text-foreground">
                {monthLabel}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 rounded-l-none"
                aria-label="Next month"
                disabled={isCurrentMonth}
                onClick={() => goToMonth(shiftMonthKey(selectedMonth, 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
            {!isCurrentMonth && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToMonth(currentMonthKey)}
              >
                This month
              </Button>
            )}
            <Button onClick={() => setCreateOpen(true)}>
              <Plus />
              Add Budget
            </Button>
          </div>
        }
      />

      {combinedError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{combinedError}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refetchBudgets();
              void refetchTransactions();
            }}
            className="shrink-0"
          >
            <RefreshCw />
            Try again
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="rounded-lg border bg-card p-5 shadow-card">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="mt-4 h-7 w-32" />
              <Skeleton className="mt-3 h-3 w-24" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryCard
            title={`Total monthly budget (${currency})`}
            value={formatActive(summary.totalBudget)}
            icon={Wallet}
            hint={`${summary.items.length} ${summary.items.length === 1 ? "category" : "categories"}`}
          />
          <SummaryCard
            title={`Total spending (${currency})`}
            value={formatActive(summary.totalSpent)}
            icon={ReceiptText}
            hint={`In budgeted categories · ${monthLabel}`}
          />
          <SummaryCard
            title="Remaining budget"
            value={formatActive(summary.totalRemaining)}
            icon={CircleDollarSign}
            hint={
              summary.items.length === 0
                ? "Add a budget to start tracking"
                : summary.totalRemaining < 0
                  ? "Over the monthly budget"
                  : "Left to spend this month"
            }
          />
        </div>
      )}

      {!isLoading && summary.items.length > 0 && (
        <SectionCard
          title="Overall progress"
          description={`${formatActive(summary.totalSpent)} of ${formatActive(summary.totalBudget)} used (${Math.round(summary.overallPercent)}%)`}
        >
          <ProgressBar
            percent={summary.overallPercent}
            label="Overall budget used"
            barClassName={
              summary.overallStatus === "exceeded"
                ? "bg-destructive"
                : summary.overallStatus === "approaching"
                  ? "bg-warning"
                  : "bg-primary"
            }
          />
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-primary" /> On track (under 80%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-warning" /> Approaching limit (80–100%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-destructive" /> Over budget
            </span>
          </div>
        </SectionCard>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="rounded-lg border bg-card p-5 shadow-card">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-4 h-7 w-24" />
              <Skeleton className="mt-4 h-2 w-full" />
              <Skeleton className="mt-3 h-3 w-40" />
            </div>
          ))}
        </div>
      ) : summary.items.length === 0 ? (
        <SectionCard contentClassName="p-0">
          <EmptyState
            icon={Wallet}
            title="No budgets yet"
            description="Create a monthly spending limit for a category to compare it against your actual expenses."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <Plus />
                Add your first budget
              </Button>
            }
          />
        </SectionCard>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {summary.items.map((item) => (
            <BudgetCard
              key={item.id}
              category={item.category}
              spent={item.spent}
              limit={item.limit}
              currency={currency}
              onEdit={() => setEditingBudget(item)}
              onDelete={() => setDeletingBudget(item)}
            />
          ))}
        </div>
      )}

      {!isLoading && summary.otherCurrencyExpenses.length > 0 && (
        <SectionCard
          title={`Other currency expenses in ${monthLabel}`}
          description={`Tracked separately from your ${currency} budgets so amounts in different currencies are never combined.`}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {summary.otherCurrencyExpenses.map((group) => (
              <div key={group.currency} className="rounded-md border bg-surface/50 p-3.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {group.currency} · {CURRENCIES[group.currency].name}
                  </span>
                  <span className="tabular font-semibold text-foreground">
                    {formatMoney(group.totalSpent, group.currency)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {group.count} {group.count === 1 ? "expense" : "expenses"} across{" "}
                  {group.categories.map((c) => c.category).join(", ")}
                </p>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <BudgetDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        categories={availableCategories}
      />

      <BudgetDialog
        open={editingBudget !== null}
        onOpenChange={(open) => !open && setEditingBudget(null)}
        categories={availableCategories}
        budget={editingBudget}
      />

      <DeleteBudgetDialog
        budget={deletingBudget}
        open={deletingBudget !== null}
        onOpenChange={(open) => !open && setDeletingBudget(null)}
      />
    </>
  );
}
