import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { usePreferences } from "@/components/providers";
import { formatCompactMoney, type CurrencyCode, type SeriesPoint } from "@/lib/finance";

import { AXIS_TICK, ChartTooltip, EXPENSE_COLOR, GRID_STROKE, INCOME_COLOR } from "./chart-card";
import { EmptyState } from "./states";

export function IncomeExpenseChart({
  data,
  currency,
}: {
  data: SeriesPoint[];
  currency?: CurrencyCode;
}) {
  const { currency: preferredCurrency } = usePreferences();
  const activeCurrency = currency ?? preferredCurrency;
  const hasActivity = data.some((point) => point.income > 0 || point.expenses > 0);

  if (!hasActivity) {
    return (
      <EmptyState
        icon={BarChart3}
        title="No activity in this period"
        description="Income and expenses for this range will appear here once recorded."
        className="h-full py-0"
      />
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={4}>
        <CartesianGrid stroke={GRID_STROKE} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={12} />
        <YAxis
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={56}
          tickFormatter={(value: number) => formatCompactMoney(value, activeCurrency)}
        />
        <Tooltip
          content={<ChartTooltip currency={activeCurrency} />}
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
        />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
        <Bar
          dataKey="income"
          name="Income"
          fill={INCOME_COLOR}
          radius={[3, 3, 0, 0]}
          maxBarSize={28}
        />
        <Bar
          dataKey="expenses"
          name="Expenses"
          fill={EXPENSE_COLOR}
          radius={[3, 3, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
