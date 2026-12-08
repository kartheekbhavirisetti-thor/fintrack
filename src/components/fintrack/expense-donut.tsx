import { PieChart as PieIcon } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { usePreferences } from "@/components/providers";
import { formatMoney, type CategoryTotal, type CurrencyCode } from "@/lib/finance";

import { categoryColor } from "./category-badge";
import { ChartTooltip } from "./chart-card";
import { EmptyState } from "./states";

/** Donut with its own legend list, sized to fill a ChartCard. */
export function ExpenseDonut({
  data,
  currency,
}: {
  data: CategoryTotal[];
  currency?: CurrencyCode;
}) {
  const { currency: preferredCurrency } = usePreferences();
  const activeCurrency = currency ?? preferredCurrency;

  if (data.length === 0) {
    return (
      <EmptyState
        icon={PieIcon}
        title="No expenses in this period"
        description="Spending by category will appear here."
        className="h-full py-0"
      />
    );
  }
  const total = data.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)_auto] gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:grid-rows-1 sm:items-center">
      <div className="relative h-full min-h-36">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="category"
              innerRadius="62%"
              outerRadius="92%"
              paddingAngle={2}
              stroke="var(--card)"
              strokeWidth={2}
            >
              {data.map((item) => (
                <Cell key={item.category} fill={categoryColor(item.category)} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip currency={activeCurrency} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs text-muted-foreground">Total</span>
          <span className="tabular text-sm font-semibold text-foreground">
            {formatMoney(total, activeCurrency)}
          </span>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm">
        {data.map((item) => (
          <li
            key={item.category}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2"
          >
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: categoryColor(item.category) }}
            />
            <span className="truncate text-muted-foreground">{item.category}</span>
            <span className="tabular font-medium text-foreground">{item.share.toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
