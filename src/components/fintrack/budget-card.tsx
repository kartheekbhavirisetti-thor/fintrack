import { AlertTriangle, CheckCircle2, CircleAlert, Pencil, Trash2 } from "lucide-react";

import { usePreferences } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { budgetStatus, formatMoney, type BudgetStatus, type CurrencyCode } from "@/lib/finance";
import { cn } from "@/lib/utils";

import { categoryColor } from "./category-badge";

const STATUS: Record<
  BudgetStatus,
  { label: string; text: string; bar: string; icon: typeof CheckCircle2 }
> = {
  normal: { label: "On track", text: "text-success", bar: "bg-primary", icon: CheckCircle2 },
  approaching: {
    label: "Approaching limit",
    text: "text-warning",
    bar: "bg-warning",
    icon: AlertTriangle,
  },
  exceeded: {
    label: "Over budget",
    text: "text-destructive",
    bar: "bg-destructive",
    icon: CircleAlert,
  },
};

export function ProgressBar({
  percent,
  barClassName,
  label,
}: {
  percent: number;
  barClassName?: string;
  label: string;
}) {
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-500",
          barClassName ?? "bg-primary",
        )}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export function BudgetCard({
  category,
  spent,
  limit,
  currency,
  onEdit,
  onDelete,
}: {
  category: string;
  spent: number;
  limit: number;
  currency?: CurrencyCode;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const { currency: preferredCurrency } = usePreferences();
  const activeCurrency = currency ?? preferredCurrency;
  const formatAmount = (value: number) => formatMoney(value, activeCurrency);

  const status = budgetStatus(spent, limit);
  const meta = STATUS[status];
  const percent = limit > 0 ? (spent / limit) * 100 : 0;
  const remaining = limit - spent;

  return (
    <div
      className={cn(
        "rounded-lg border bg-card p-5 shadow-card",
        status === "exceeded" &&
          "border-destructive/40 bg-destructive/[0.02] dark:bg-destructive/[0.06]",
        status === "approaching" && "border-warning/40 bg-warning/[0.02] dark:bg-warning/[0.06]",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 pt-0.5">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: categoryColor(category) }}
          />
          <p className="truncate text-sm font-semibold text-foreground">{category}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className={cn("inline-flex items-center gap-1 text-xs font-medium", meta.text)}>
            <meta.icon className="size-3.5" />
            {meta.label}
          </span>
          {(onEdit || onDelete) && (
            <div className="ml-1 flex items-center gap-0.5">
              {onEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-foreground"
                  aria-label={`Edit ${category} budget`}
                  onClick={onEdit}
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
              {onDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  aria-label={`Delete ${category} budget`}
                  onClick={onDelete}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-3">
        <p className="tabular text-xl font-semibold text-foreground">{formatAmount(spent)}</p>
        <p className="tabular text-sm text-muted-foreground">of {formatAmount(limit)}</p>
      </div>

      <div className="mt-3">
        <ProgressBar percent={percent} barClassName={meta.bar} label={`${category} budget used`} />
      </div>

      <div className="mt-2.5 flex items-center justify-between text-xs">
        <span className="tabular text-muted-foreground">{Math.round(percent)}% used</span>
        <span
          className={cn(
            "tabular font-medium",
            remaining < 0 ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {remaining < 0
            ? `${formatAmount(Math.abs(remaining))} over`
            : `${formatAmount(remaining)} left`}
        </span>
      </div>
    </div>
  );
}
