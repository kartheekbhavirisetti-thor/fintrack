import { ClientOnly } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { usePreferences } from "@/components/providers";
import { formatMoney, type CurrencyCode } from "@/lib/finance";

import { SectionCard } from "./page-header";
import { LoadingState } from "./states";

/** Shared Recharts styling so every chart reads the same. */
export const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12 } as const;
export const GRID_STROKE = "var(--border)";
export const INCOME_COLOR = "var(--chart-1)";
export const EXPENSE_COLOR = "var(--chart-5)";

export function ChartCard({
  title,
  description,
  action,
  height = 280,
  className,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  height?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <SectionCard
      title={title}
      {...(description ? { description } : {})}
      {...(action ? { action } : {})}
      {...(className ? { className } : {})}
    >
      {/* Charts measure their container, so they render in the browser only. */}
      <ClientOnly fallback={<LoadingState height={height} label={`Loading ${title}`} />}>
        <div style={{ height }} className="w-full min-w-0">
          {children}
        </div>
      </ClientOnly>
    </SectionCard>
  );
}

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  payload?: { fill?: string };
}

export function ChartTooltip({
  active,
  payload,
  label,
  format = "money",
  currency,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  format?: "money" | "percent";
  currency?: CurrencyCode;
}) {
  const { currency: preferredCurrency } = usePreferences();
  const activeCurrency = currency ?? preferredCurrency;

  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-elevated dark:border-white/12">
      {label !== undefined && label !== "" && (
        <p className="mb-1.5 font-medium text-foreground">{label}</p>
      )}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          const value = Number(entry.value ?? 0);
          return (
            <div key={index} className="flex items-center justify-between gap-6">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span
                  className="size-2 rounded-full"
                  style={{
                    backgroundColor: entry.color ?? entry.payload?.fill ?? "var(--chart-1)",
                  }}
                />
                {entry.name}
              </span>
              <span className="tabular font-medium text-foreground">
                {format === "percent" ? `${value.toFixed(1)}%` : formatMoney(value, activeCurrency)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
