import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function SummaryCard({
  title,
  value,
  icon: Icon,
  trend,
  trendLabel = "vs previous period",
  upIsGood = true,
  hint,
}: {
  title: string;
  value: string;
  icon: LucideIcon;
  /** Percentage change against the previous period; omit or pass null to hide. */
  trend?: number | null | undefined;
  trendLabel?: string;
  upIsGood?: boolean;
  hint?: string | undefined;
}) {
  const hasTrend = typeof trend === "number" && Number.isFinite(trend);
  const up = hasTrend && trend >= 0;
  const good = up === upIsGood;

  return (
    <div className="rounded-lg border bg-card p-5 shadow-card transition-[box-shadow,border-color] hover:shadow-elevated dark:hover:border-white/14">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{title}</p>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
          <Icon className="size-4" />
        </span>
      </div>
      <p className="tabular mt-3 truncate text-2xl font-semibold tracking-tight text-foreground">
        {value}
      </p>
      <div className="mt-2 flex min-h-5 items-center gap-1.5 text-xs">
        {hasTrend ? (
          <>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium",
                good ? "text-success" : "text-destructive",
              )}
            >
              {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {Math.abs(trend).toFixed(1)}%
            </span>
            <span className="text-muted-foreground">{trendLabel}</span>
          </>
        ) : (
          <span className="text-muted-foreground">{hint ?? "No earlier period to compare"}</span>
        )}
      </div>
    </div>
  );
}
