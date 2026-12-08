import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type InsightTone = "neutral" | "positive" | "warning" | "danger";

const TONES: Record<InsightTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  positive: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-destructive/10 text-destructive",
};

export function InsightCard({
  icon: Icon,
  label,
  value,
  description,
  tone = "neutral",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  description: string;
  tone?: InsightTone;
}) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-card">
      <div className="flex items-center gap-2.5">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", TONES[tone])}>
          <Icon className="size-4" />
        </span>
        <p className="min-w-0 truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      </div>
      <p className="tabular mt-3 truncate text-lg font-semibold text-foreground">{value}</p>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
