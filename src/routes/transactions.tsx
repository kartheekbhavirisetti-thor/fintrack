import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, ChevronLeft, ChevronRight, Plus, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import {
  DeleteTransactionDialog,
  TransactionDetailDialog,
} from "@/components/fintrack/transaction-detail-dialog";
import { TransactionModal } from "@/components/fintrack/transaction-modal";
import { TransactionTable } from "@/components/fintrack/transaction-table";
import { usePreferences, useTransactions } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CURRENCIES,
  EXPENSE_CATEGORIES,
  formatMoney,
  getRange,
  getTodayISO,
  getTransactionCurrencies,
  INCOME_CATEGORIES,
  isCurrencyCode,
  isRangeId,
  isValidIsoDate,
  RANGE_OPTIONS,
  summarizeByCurrency,
  type CurrencyCode,
  type RangeId,
  type Transaction,
  type TransactionType,
} from "@/lib/finance";
import { pageHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

interface TransactionSearch {
  q?: string;
  type?: TransactionType;
  category?: string;
  range?: RangeId;
  from?: string;
  to?: string;
  currency?: CurrencyCode;
}

const ALL_CATEGORIES: readonly string[] = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
const PAGE_SIZE = 12;

export const Route = createFileRoute("/transactions")({
  validateSearch: (search: Record<string, unknown>): TransactionSearch => {
    const result: TransactionSearch = {};
    const q = search["q"];
    const type = search["type"];
    const category = search["category"];
    const range = search["range"];
    const from = search["from"];
    const to = search["to"];
    const currency = search["currency"];

    if (typeof q === "string" && q.trim()) result.q = q.slice(0, 80);
    if (type === "income" || type === "expense") result.type = type;
    if (typeof category === "string" && ALL_CATEGORIES.includes(category)) {
      result.category = category;
    }
    if (isRangeId(range)) result.range = range;
    if (typeof from === "string" && isValidIsoDate(from)) result.from = from;
    if (typeof to === "string" && isValidIsoDate(to)) result.to = to;
    if (isCurrencyCode(currency)) result.currency = currency;
    return result;
  },
  head: () =>
    pageHead("Transactions", "Search, filter and manage your income and expenses in FinTrack."),
  component: TransactionsPage,
});

/** Returns the search without one key, so cleared filters drop out of the URL. */
function without<K extends keyof TransactionSearch>(
  search: TransactionSearch,
  key: K,
): Omit<TransactionSearch, K> {
  const { [key]: removed, ...rest } = search;
  void removed;
  return rest;
}

function TransactionsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { currency: preferredCurrency } = usePreferences();
  const { transactions, isLoading, error, refetch } = useTransactions();

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [viewingTx, setViewingTx] = useState<Transaction | null>(null);
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState(search.q ?? "");

  // Keeps the search box in sync when a search arrives from the header.
  useEffect(() => setQuery(search.q ?? ""), [search.q]);

  const update = (next: (prev: TransactionSearch) => TransactionSearch) => {
    setPage(1);
    void navigate({ to: ".", search: next, replace: true });
  };

  const onQuery = (value: string) => {
    setQuery(value);
    update((prev) => (value.trim() ? { ...prev, q: value } : without(prev, "q")));
  };

  const availableCurrencies = useMemo(
    () => getTransactionCurrencies(transactions, preferredCurrency),
    [transactions, preferredCurrency],
  );

  const filtered = useMemo(() => {
    const q = (search.q ?? "").trim().toLowerCase();
    const presetRange = search.range ? getRange(search.range, getTodayISO()) : null;

    return transactions.filter((t) => {
      if (search.type && t.type !== search.type) return false;
      if (search.category && t.category !== search.category) return false;
      if (search.currency && t.currency !== search.currency) return false;
      if (presetRange && (t.date < presetRange.start || t.date > presetRange.end)) return false;
      if (search.from && t.date < search.from) return false;
      if (search.to && t.date > search.to) return false;
      if (
        q &&
        !`${t.description} ${t.category} ${t.paymentMethod} ${t.notes} ${t.currency}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    transactions,
    search.q,
    search.type,
    search.category,
    search.currency,
    search.range,
    search.from,
    search.to,
  ]);

  const currencySummaries = useMemo(
    () => summarizeByCurrency(filtered, preferredCurrency),
    [filtered, preferredCurrency],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const hasFilters = Boolean(
    search.q ||
    search.type ||
    search.category ||
    search.range ||
    search.from ||
    search.to ||
    search.currency,
  );
  const categories =
    search.type === "income"
      ? INCOME_CATEGORIES
      : search.type === "expense"
        ? EXPENSE_CATEGORIES
        : ALL_CATEGORIES;

  const isEmptyAccount = !isLoading && !error && transactions.length === 0;

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Review, search, filter, and manage your income and expenses."
        actions={
          <Button onClick={() => setCreateModalOpen(true)}>
            <Plus />
            Add Transaction
          </Button>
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

      {currencySummaries.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {currencySummaries.map((item) => (
            <div key={item.currency} className="rounded-lg border bg-card px-4 py-3 shadow-card">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {item.currency} · {CURRENCIES[item.currency].name}
                </span>
                <span>
                  {item.count} {item.count === 1 ? "transaction" : "transactions"}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-muted-foreground">Income</dt>
                  <dd className="tabular mt-0.5 font-medium text-success">
                    {formatMoney(item.income, item.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Expenses</dt>
                  <dd className="tabular mt-0.5 font-medium text-foreground">
                    {formatMoney(item.expenses, item.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Net</dt>
                  <dd
                    className={cn(
                      "tabular mt-0.5 font-semibold",
                      item.net >= 0 ? "text-success" : "text-destructive",
                    )}
                  >
                    {formatMoney(item.net, item.currency)}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      )}

      <SectionCard contentClassName="p-0">
        <div className="flex flex-col gap-3 border-b p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => onQuery(event.target.value)}
                placeholder="Search by description, category, payment method, or notes"
                aria-label="Search transactions list"
                className="h-9 pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Transaction type"
                className="inline-flex rounded-md bg-muted p-1"
              >
                {(
                  [
                    { value: undefined, label: "All" },
                    { value: "income", label: "Income" },
                    { value: "expense", label: "Expense" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={search.type === option.value}
                    onClick={() =>
                      update((prev) => {
                        // A category from the other type would hide everything, so it is cleared.
                        const base = without(without(prev, "type"), "category");
                        return option.value ? { ...base, type: option.value } : base;
                      })
                    }
                    className={cn(
                      "cursor-pointer rounded-sm px-3 py-1 text-sm font-medium transition-colors",
                      search.type === option.value
                        ? "bg-card text-foreground shadow-card"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <Select
                value={search.range ?? "all"}
                onValueChange={(value) =>
                  update((prev) => {
                    const clearedCustom = without(without(prev, "from"), "to");
                    return isRangeId(value)
                      ? { ...clearedCustom, range: value }
                      : without(clearedCustom, "range");
                  })
                }
              >
                <SelectTrigger aria-label="Date preset filter" className="h-9 w-38">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All dates</SelectItem>
                  {RANGE_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={search.category ?? "all"}
                onValueChange={(value) =>
                  update((prev) =>
                    value === "all" ? without(prev, "category") : { ...prev, category: value },
                  )
                }
              >
                <SelectTrigger aria-label="Category filter" className="h-9 w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {availableCurrencies.length > 1 && (
                <Select
                  value={search.currency ?? "all"}
                  onValueChange={(value) =>
                    update((prev) =>
                      isCurrencyCode(value)
                        ? { ...prev, currency: value }
                        : without(prev, "currency"),
                    )
                  }
                >
                  <SelectTrigger aria-label="Currency filter" className="h-9 w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All currencies</SelectItem>
                    {availableCurrencies.map((code) => (
                      <SelectItem key={code} value={code}>
                        {code} · {CURRENCIES[code].symbol}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <label htmlFor="tx-filter-from" className="font-medium">
              From
            </label>
            <Input
              id="tx-filter-from"
              type="date"
              value={search.from ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                update((prev) => {
                  const base = without(prev, "range");
                  return isValidIsoDate(value) ? { ...base, from: value } : without(base, "from");
                });
              }}
              aria-label="Filter start date"
              className="h-8 w-36 text-xs"
            />
            <label htmlFor="tx-filter-to" className="font-medium">
              To
            </label>
            <Input
              id="tx-filter-to"
              type="date"
              value={search.to ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                update((prev) => {
                  const base = without(prev, "range");
                  return isValidIsoDate(value) ? { ...base, to: value } : without(base, "to");
                });
              }}
              aria-label="Filter end date"
              className="h-8 w-36 text-xs"
            />
            {hasFilters && (
              <Button variant="ghost" size="sm" className="h-8" onClick={() => update(() => ({}))}>
                <X />
                Clear filters
              </Button>
            )}
          </div>
        </div>

        <TransactionTable
          transactions={rows}
          loading={isLoading}
          emptyTitle={isEmptyAccount ? "No transactions yet" : "No matching transactions"}
          emptyDescription={
            isEmptyAccount
              ? "Add your first income or expense to start tracking your balance and spending."
              : "Try adjusting your search query, date range, category, or currency filter."
          }
          emptyAction={
            hasFilters ? (
              <Button variant="outline" onClick={() => update(() => ({}))}>
                Clear filters
              </Button>
            ) : (
              <Button onClick={() => setCreateModalOpen(true)}>
                <Plus />
                Add your first transaction
              </Button>
            )
          }
          onView={setViewingTx}
          onEdit={setEditingTx}
          onDelete={setDeletingTx}
        />

        <div className="flex flex-col gap-3 border-t px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            {filtered.length === 0
              ? "0 transactions"
              : `Showing ${(current - 1) * PAGE_SIZE + 1}–${Math.min(current * PAGE_SIZE, filtered.length)} of ${filtered.length} transactions`}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft />
              Previous
            </Button>
            <span className="tabular px-1">
              Page {current} of {pageCount}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={current >= pageCount}
              onClick={() => setPage(current + 1)}
            >
              Next
              <ChevronRight />
            </Button>
          </div>
        </div>
      </SectionCard>

      <TransactionModal open={createModalOpen} onOpenChange={setCreateModalOpen} />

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
