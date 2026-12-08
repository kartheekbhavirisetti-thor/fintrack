import { CalendarDays, CheckCircle2, Eye, Pencil, Target, Trash2 } from "lucide-react";

import { usePreferences } from "@/components/providers";
import { Button } from "@/components/ui/button";
import {
  formatDate,
  formatMoney,
  progressPercent,
  type CurrencyCode,
  type Goal,
} from "@/lib/finance";
import { cn } from "@/lib/utils";

import { ProgressBar } from "./budget-card";

export function GoalCard({
  goal,
  currency,
  onView,
  onEdit,
  onDelete,
}: {
  goal: Goal;
  currency?: CurrencyCode;
  onView?: (goal: Goal) => void;
  onEdit?: (goal: Goal) => void;
  onDelete?: (goal: Goal) => void;
}) {
  const { currency: preferredCurrency } = usePreferences();
  const activeCurrency = currency ?? preferredCurrency;
  const formatAmount = (value: number) => formatMoney(value, activeCurrency);

  const percent = progressPercent(goal.current, goal.target);
  const remaining = Math.max(0, goal.target - goal.current);
  const reached = goal.target > 0 && goal.current >= goal.target;

  return (
    <div
      className={cn(
        "rounded-lg border bg-card p-5 shadow-card",
        reached && "border-primary/40 bg-primary/[0.02] dark:bg-primary/[0.06]",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-md",
              reached
                ? "bg-primary text-primary-foreground"
                : "bg-primary-soft text-primary-strong",
            )}
          >
            {reached ? <CheckCircle2 className="size-4" /> : <Target className="size-4" />}
          </span>
          <div className="min-w-0">
            {onView ? (
              <button
                type="button"
                onClick={() => onView(goal)}
                className="block max-w-full cursor-pointer truncate text-left text-sm font-semibold text-foreground transition-colors hover:text-primary-strong"
              >
                {goal.name}
              </button>
            ) : (
              <p className="truncate text-sm font-semibold text-foreground">{goal.name}</p>
            )}
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <CalendarDays className="size-3.5" />
              Target date {formatDate(goal.targetDate)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="tabular mr-1 text-sm font-semibold text-primary-strong">{percent}%</span>
          {onView && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              aria-label={`View ${goal.name}`}
              onClick={() => onView(goal)}
            >
              <Eye className="size-3.5" />
            </Button>
          )}
          {onEdit && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              aria-label={`Edit ${goal.name}`}
              onClick={() => onEdit(goal)}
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
              aria-label={`Delete ${goal.name}`}
              onClick={() => onDelete(goal)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="mt-5">
        <ProgressBar percent={percent} label={`${goal.name} progress`} />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Current saved</dt>
          <dd className="tabular mt-0.5 font-semibold text-foreground">
            {formatAmount(goal.current)}
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-xs text-muted-foreground">Target amount</dt>
          <dd className="tabular mt-0.5 font-semibold text-foreground">
            {formatAmount(goal.target)}
          </dd>
        </div>
      </dl>
      <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
        {reached ? (
          <span className="font-medium text-success">Goal reached</span>
        ) : (
          `${formatAmount(remaining)} remaining`
        )}
      </p>
    </div>
  );
}
