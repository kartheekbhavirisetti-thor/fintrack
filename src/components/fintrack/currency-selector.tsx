import { CURRENCIES, formatMoney, type CurrencyCode, type CurrencySummary } from "@/lib/finance";
import { cn } from "@/lib/utils";

import { SectionCard } from "./page-header";

/**
 * Compact segmented control shown only when the user has transactions in more than one currency.
 * Keeps totals and charts strictly separated by currency.
 */
export function CurrencySwitcher({
  currencies,
  value,
  onChange,
}: {
  currencies: CurrencyCode[];
  value: CurrencyCode;
  onChange: (next: CurrencyCode) => void;
}) {
  if (currencies.length <= 1) return null;

  return (
    <div
      role="group"
      aria-label="Filter metrics by currency"
      className="inline-flex flex-wrap items-center gap-0.5 rounded-md bg-muted p-1"
    >
      {currencies.map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={value === code}
          onClick={() => onChange(code)}
          className={cn(
            "cursor-pointer rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
            value === code
              ? "bg-card text-foreground shadow-card"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {code} · {CURRENCIES[code].symbol}
        </button>
      ))}
    </div>
  );
}

/**
 * Displays per-currency totals side-by-side whenever multiple currencies exist in the active set,
 * guaranteeing different currencies are never added together.
 */
export function MultiCurrencyBreakdown({
  summaries,
  activeCurrency,
  onSelectCurrency,
  title = "Totals by currency",
  description = "Amounts in different currencies are grouped separately and never combined.",
}: {
  summaries: CurrencySummary[];
  activeCurrency: CurrencyCode;
  onSelectCurrency: (currency: CurrencyCode) => void;
  title?: string;
  description?: string;
}) {
  if (summaries.length <= 1) return null;

  return (
    <SectionCard title={title} description={description}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {summaries.map((item) => {
          const isSelected = item.currency === activeCurrency;
          return (
            <button
              key={item.currency}
              type="button"
              onClick={() => onSelectCurrency(item.currency)}
              className={cn(
                "cursor-pointer rounded-md border p-3.5 text-left transition-colors",
                isSelected
                  ? "border-primary bg-primary/5"
                  : "border-border bg-card hover:border-primary/40 hover:bg-surface/60",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {item.currency} · {CURRENCIES[item.currency].name}
                </span>
                <span className="text-xs text-muted-foreground">
                  {item.count} {item.count === 1 ? "entry" : "entries"}
                </span>
              </div>
              <dl className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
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
            </button>
          );
        })}
      </div>
    </SectionCard>
  );
}
