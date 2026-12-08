import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Percent,
  PieChart as PieChartIcon,
  Plus,
  RefreshCw,
  Scale,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";

import { CategoryBadge, categoryColor } from "@/components/fintrack/category-badge";
import { ChartCard } from "@/components/fintrack/chart-card";
import { CurrencySwitcher, MultiCurrencyBreakdown } from "@/components/fintrack/currency-selector";
import { DateRangeSelector } from "@/components/fintrack/date-range-selector";
import { ExpenseDonut } from "@/components/fintrack/expense-donut";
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
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  capRange,
  filterByRange,
  formatMoney,
  formatRange,
  getRange,
  getTodayISO,
  getTransactionCurrencies,
  isRangeId,
  isValidIsoDate,
  summarizeByCurrency,
  type CurrencyCode,
  type DateRange,
  type RangeId,
} from "@/lib/finance";
import { buildFinancialReport, exportReportCsv, monthlyRowsToSeries } from "@/lib/reports";
import { pageHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

interface ReportsSearch {
  range?: RangeId;
  from?: string;
  to?: string;
}

const DEFAULT_REPORT_RANGE: RangeId = "this-year";

export const Route = createFileRoute("/reports")({
  validateSearch: (search: Record<string, unknown>): ReportsSearch => {
    const result: ReportsSearch = {};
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
      "Reports",
      "Monthly income and expense reports, category breakdowns, multi-currency summaries, and CSV export in FinTrack.",
    ),
  component: ReportsPage,
});

function ReportsPage() {
  const { range = DEFAULT_REPORT_RANGE, from, to } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { transactions, isLoading, error, refetch } = useTransactions();
  const { currency: preferredCurrency } = usePreferences();

  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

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

  const { shownRange, report, currencySummaries, monthlySeries } = useMemo(() => {
    const presetShown = capRange(getRange(range, today), today);
    let shown: DateRange;
    if (from || to) {
      const start = from ?? presetShown.start;
      const end = to ?? today;
      shown = start <= end ? { start, end } : { start: end, end: start };
    } else {
      shown = presetShown;
    }

    const inRangeAllCurrencies = filterByRange(transactions, shown);
    const summaries = summarizeByCurrency(inRangeAllCurrencies, preferredCurrency);
    const nextReport = buildFinancialReport(transactions, shown, activeCurrency);

    return {
      shownRange: shown,
      report: nextReport,
      currencySummaries: summaries,
      monthlySeries: monthlyRowsToSeries(nextReport.monthly),
    };
  }, [transactions, range, from, to, today, activeCurrency, preferredCurrency]);

  const rangeLabel = formatRange(shownRange);
  const formatActive = (amount: number) => formatMoney(amount, activeCurrency);
  const isEmptyAccount = !isLoading && !error && transactions.length === 0;
  const canExport = !isLoading && !error && report.hasActivity;

  async function handleExportCsv() {
    if (!canExport || exporting) return;
    setExportError(null);
    setExportMessage(null);
    setExporting(true);
    try {
      const result = await exportReportCsv(report);
      if (!result.cancelled) {
        setExportMessage(`Exported ${result.filename} (${report.currency}).`);
      }
    } catch (exportErr) {
      setExportError(
        exportErr instanceof Error && exportErr.message
          ? exportErr.message
          : "Could not export the CSV report. Please try again.",
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Reports"
        description="Review monthly income and expense statements, category spending, and export reports to CSV."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CurrencySwitcher
              currencies={currencies}
              value={activeCurrency}
              onChange={(next) => {
                setSelectedCurrency(next);
                setExportMessage(null);
                setExportError(null);
              }}
            />
            <DateRangeSelector
              value={range}
              onChange={(next) => {
                setExportMessage(null);
                setExportError(null);
                void navigate({ to: ".", search: { range: next }, replace: true });
              }}
            />
            <Button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={!canExport || exporting}
            >
              {exporting ? <Loader2 className="animate-spin" /> : <Download />}
              {exporting ? "Exporting..." : "Export CSV"}
            </Button>
          </div>
        }
      />

      <SectionCard contentClassName="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Custom date range:</span>
          <label htmlFor="reports-from">From</label>
          <Input
            id="reports-from"
            type="date"
            value={from ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setExportMessage(null);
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
            aria-label="Report start date"
            className="h-8 w-36 text-xs"
          />
          <label htmlFor="reports-to">To</label>
          <Input
            id="reports-to"
            type="date"
            value={to ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setExportMessage(null);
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
            aria-label="Report end date"
            className="h-8 w-36 text-xs"
          />
          {hasCustomRange && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => {
                setExportMessage(null);
                void navigate({ to: ".", search: { range }, replace: true });
              }}
            >
              <X />
              Reset dates
            </Button>
          )}
        </div>
        <span className="text-xs text-muted-foreground">
          Showing {activeCurrency} · {rangeLabel}
        </span>
      </SectionCard>

      {exportMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm text-foreground"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-primary" />
            <p>{exportMessage}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExportMessage(null)}
            aria-label="Dismiss export notice"
            className="h-7 px-2"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      {exportError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <p>{exportError}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExportError(null)}
            aria-label="Dismiss export error"
            className="h-7 px-2"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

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
            icon={FileSpreadsheet}
            title="No financial reports yet"
            description="Record your first income or expense transaction to generate monthly reports, category expense breakdowns, and CSV exports."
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
                title={`Total income (${activeCurrency})`}
                value={formatActive(report.summary.income)}
                icon={ArrowDownLeft}
                hint={rangeLabel}
              />
              <SummaryCard
                title={`Total expenses (${activeCurrency})`}
                value={formatActive(report.summary.expenses)}
                icon={ArrowUpRight}
                hint={rangeLabel}
              />
              <SummaryCard
                title={`Net balance (${activeCurrency})`}
                value={formatActive(report.summary.net)}
                icon={Scale}
                hint={report.summary.net >= 0 ? "Net surplus" : "Net deficit"}
              />
              <SummaryCard
                title="Savings rate"
                value={`${report.savingsRate.toFixed(1)}%`}
                icon={Percent}
                hint={`${report.summary.count} ${report.summary.count === 1 ? "transaction" : "transactions"} in ${activeCurrency}`}
              />
            </div>
          )}

          <MultiCurrencyBreakdown
            summaries={currencySummaries}
            activeCurrency={activeCurrency}
            onSelectCurrency={(next) => {
              setSelectedCurrency(next);
              setExportMessage(null);
            }}
            title={`Currency-wise summary (${rangeLabel})`}
            description="Each currency is reported independently and never combined."
          />

          {!isLoading && !error && !report.hasActivity ? (
            <SectionCard>
              <EmptyState
                icon={FileSpreadsheet}
                title={`No ${activeCurrency} transactions in this date range`}
                description={`No ${activeCurrency} entries were found between ${rangeLabel}. Try choosing a wider date range, switching currency, or adding a transaction.`}
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {hasCustomRange && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          void navigate({
                            to: ".",
                            search: { range: DEFAULT_REPORT_RANGE },
                            replace: true,
                          })
                        }
                      >
                        Reset date range
                      </Button>
                    )}
                    <Button type="button" onClick={() => setModalOpen(true)}>
                      <Plus />
                      Add transaction
                    </Button>
                  </div>
                }
              />
            </SectionCard>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard
                  title={`Income vs. expenses (${activeCurrency})`}
                  description={`Monthly comparison · ${rangeLabel}`}
                >
                  {isLoading ? (
                    <LoadingState label="Loading monthly report chart" />
                  ) : (
                    <IncomeExpenseChart data={monthlySeries} currency={activeCurrency} />
                  )}
                </ChartCard>

                <ChartCard
                  title={`Category-wise expense breakdown (${activeCurrency})`}
                  description={rangeLabel}
                >
                  {isLoading ? (
                    <LoadingState label="Loading category breakdown" />
                  ) : (
                    <ExpenseDonut data={report.categories} currency={activeCurrency} />
                  )}
                </ChartCard>
              </div>

              <SectionCard
                title={`Monthly income & expense report (${activeCurrency})`}
                description={`Calendar month breakdown for ${rangeLabel}. Amounts are strictly in ${activeCurrency}.`}
                contentClassName="p-0"
              >
                {isLoading ? (
                  <div className="p-6">
                    <LoadingState label="Loading monthly breakdown" />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Month</TableHead>
                          <TableHead className="text-right">Income</TableHead>
                          <TableHead className="text-right">Expenses</TableHead>
                          <TableHead className="text-right">Net balance</TableHead>
                          <TableHead className="text-right">Savings rate</TableHead>
                          <TableHead className="text-right">Transactions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.monthly.map((row) => (
                          <TableRow key={row.monthKey}>
                            <TableCell className="font-medium text-foreground">
                              {row.label}
                            </TableCell>
                            <TableCell className="tabular text-right font-medium text-success">
                              {formatActive(row.income)}
                            </TableCell>
                            <TableCell className="tabular text-right text-foreground">
                              {formatActive(row.expenses)}
                            </TableCell>
                            <TableCell
                              className={cn(
                                "tabular text-right font-semibold",
                                row.net >= 0 ? "text-success" : "text-destructive",
                              )}
                            >
                              {formatActive(row.net)}
                            </TableCell>
                            <TableCell className="tabular text-right text-muted-foreground">
                              {row.savingsRate !== null ? `${row.savingsRate.toFixed(1)}%` : "—"}
                            </TableCell>
                            <TableCell className="tabular text-right text-muted-foreground">
                              {row.transactionCount}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter>
                        <TableRow>
                          <TableCell className="font-semibold text-foreground">
                            Period total ({activeCurrency})
                          </TableCell>
                          <TableCell className="tabular text-right font-semibold text-success">
                            {formatActive(report.summary.income)}
                          </TableCell>
                          <TableCell className="tabular text-right font-semibold text-foreground">
                            {formatActive(report.summary.expenses)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "tabular text-right font-semibold",
                              report.summary.net >= 0 ? "text-success" : "text-destructive",
                            )}
                          >
                            {formatActive(report.summary.net)}
                          </TableCell>
                          <TableCell className="tabular text-right font-semibold text-foreground">
                            {report.summary.income > 0 ? `${report.savingsRate.toFixed(1)}%` : "—"}
                          </TableCell>
                          <TableCell className="tabular text-right font-semibold text-foreground">
                            {report.summary.count}
                          </TableCell>
                        </TableRow>
                      </TableFooter>
                    </Table>
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title={`Category-wise expense table (${activeCurrency})`}
                description={`Expense share and transaction counts for ${rangeLabel}.`}
                {...(report.categories.length > 0 && !isLoading ? { contentClassName: "p-0" } : {})}
              >
                {isLoading ? (
                  <LoadingState label="Loading category report" />
                ) : report.categories.length === 0 ? (
                  <EmptyState
                    icon={PieChartIcon}
                    title="No expenses in this period"
                    description={`All ${activeCurrency} transactions in ${rangeLabel} are income. Category expense totals will appear once expenses are recorded.`}
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Transactions</TableHead>
                          <TableHead className="text-right">Total spent</TableHead>
                          <TableHead className="w-48">Share of expenses</TableHead>
                          <TableHead className="text-right">Average</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.categories.map((item) => (
                          <TableRow key={item.category}>
                            <TableCell>
                              <CategoryBadge category={item.category} />
                            </TableCell>
                            <TableCell className="tabular text-right text-muted-foreground">
                              {item.count}
                            </TableCell>
                            <TableCell className="tabular text-right font-medium text-foreground">
                              {formatActive(item.amount)}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2.5">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.min(100, Math.max(2, item.share))}%`,
                                      backgroundColor: categoryColor(item.category),
                                    }}
                                  />
                                </div>
                                <span className="tabular w-12 text-right text-xs font-medium text-foreground">
                                  {item.share.toFixed(1)}%
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="tabular text-right text-muted-foreground">
                              {formatActive(item.average)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </SectionCard>
            </>
          )}
        </>
      )}

      <TransactionModal open={modalOpen} onOpenChange={setModalOpen} />
    </>
  );
}
