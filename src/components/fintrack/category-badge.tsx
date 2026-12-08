import { cn } from "@/lib/utils";

const CATEGORY_COLORS: Record<string, string> = {
  Food: "var(--chart-1)",
  Shopping: "var(--chart-3)",
  Transportation: "var(--chart-2)",
  Housing: "var(--chart-5)",
  Entertainment: "var(--chart-4)",
  Utilities: "var(--chart-7)",
  Others: "var(--chart-6)",
  Salary: "var(--chart-1)",
  Freelance: "var(--chart-2)",
  Investments: "var(--chart-3)",
  "Other Income": "var(--chart-5)",
};

export function categoryColor(category: string) {
  return CATEGORY_COLORS[category] ?? "var(--chart-5)";
}

export function CategoryBadge({ category, className }: { category: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-foreground dark:border-white/10 dark:bg-surface/90",
        className,
      )}
    >
      <span className="size-2 rounded-full" style={{ backgroundColor: categoryColor(category) }} />
      {category}
    </span>
  );
}
