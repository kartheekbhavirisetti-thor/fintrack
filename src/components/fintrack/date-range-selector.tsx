import { CalendarDays } from "lucide-react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isRangeId, RANGE_OPTIONS, type RangeId } from "@/lib/finance";
import { cn } from "@/lib/utils";

export function DateRangeSelector({
  value,
  onChange,
  className,
}: {
  value: RangeId;
  onChange: (range: RangeId) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(next) => isRangeId(next) && onChange(next)}>
      <SelectTrigger aria-label="Date range" className={cn("h-9 w-44 bg-card", className)}>
        <span className="flex items-center gap-2">
          <CalendarDays className="size-4 text-muted-foreground" />
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent align="end">
        {RANGE_OPTIONS.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
