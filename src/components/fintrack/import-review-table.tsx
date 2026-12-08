import { AlertCircle, CheckCircle2, Copy } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  categoriesFor,
  CURRENCY_CODES,
  PAYMENT_METHODS,
  type CurrencyCode,
  type TransactionType,
} from "@/lib/finance";
import type { ReviewableImportRow } from "@/lib/statement-parser";
import { cn } from "@/lib/utils";

type FilterTab = "all" | "ready" | "issues" | "duplicates";

export function ImportReviewTable({
  rows,
  onUpdateRow,
  onToggleRow,
  onSelectAllReady,
  onDeselectAll,
}: {
  rows: ReviewableImportRow[];
  onUpdateRow: (rowId: string, patch: Partial<ReviewableImportRow>) => void;
  onToggleRow: (rowId: string, selected: boolean) => void;
  onSelectAllReady: () => void;
  onDeselectAll: () => void;
}) {
  const [filter, setFilter] = useState<FilterTab>("all");

  const counts = useMemo(() => {
    let ready = 0;
    let issues = 0;
    let duplicates = 0;
    let selected = 0;
    for (const row of rows) {
      if (row.errors.length > 0) issues += 1;
      else if (row.duplicateKind !== "none") duplicates += 1;
      else ready += 1;
      if (row.selected) selected += 1;
    }
    return { total: rows.length, ready, issues, duplicates, selected };
  }, [rows]);

  const visibleRows = useMemo(() => {
    return rows.filter((row) => {
      if (filter === "ready") return row.errors.length === 0 && row.duplicateKind === "none";
      if (filter === "issues") return row.errors.length > 0;
      if (filter === "duplicates") return row.duplicateKind !== "none";
      return true;
    });
  }, [rows, filter]);

  const hasBalanceColumn = useMemo(() => rows.some((r) => Boolean(r.balance.trim())), [rows]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter extracted rows"
          className="inline-flex flex-wrap gap-1 rounded-md bg-muted p-1"
        >
          {(
            [
              { id: "all", label: `All (${counts.total})` },
              { id: "ready", label: `Ready (${counts.ready})` },
              { id: "issues", label: `Needs review (${counts.issues})` },
              { id: "duplicates", label: `Duplicates (${counts.duplicates})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={cn(
                "cursor-pointer rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
                filter === tab.id
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">
            <strong className="font-semibold text-foreground">{counts.selected}</strong> selected
            for import
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={onSelectAllReady}
          >
            Select all ready
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={onDeselectAll}
          >
            Clear selection
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 pl-3">Import</TableHead>
              <TableHead className="min-w-36">Date</TableHead>
              <TableHead className="min-w-52">Description &amp; Reference</TableHead>
              <TableHead className="min-w-28">Type</TableHead>
              <TableHead className="min-w-28">Amount</TableHead>
              <TableHead className="min-w-24">Currency</TableHead>
              <TableHead className="min-w-36">Category</TableHead>
              <TableHead className="min-w-32">Method</TableHead>
              {hasBalanceColumn && <TableHead className="min-w-24 text-right">Balance</TableHead>}
              <TableHead className="min-w-44 pr-3">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleRows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={hasBalanceColumn ? 10 : 9}
                  className="py-8 text-center text-sm text-muted-foreground"
                >
                  No rows match this filter.
                </TableCell>
              </TableRow>
            ) : (
              visibleRows.map((row) => {
                const hasErrors = row.errors.length > 0;
                const categories = row.type ? categoriesFor(row.type) : [];

                return (
                  <TableRow
                    key={row.rowId}
                    className={cn(
                      hasErrors && "bg-destructive/[0.03]",
                      !hasErrors && row.duplicateKind !== "none" && "bg-warning/[0.04]",
                    )}
                  >
                    <TableCell className="pl-3 align-top pt-3">
                      <Checkbox
                        checked={row.selected}
                        disabled={hasErrors}
                        aria-label={`Select row ${row.sourceRowNumber}`}
                        onCheckedChange={(checked) => onToggleRow(row.rowId, checked === true)}
                      />
                    </TableCell>

                    <TableCell className="align-top">
                      <Input
                        type="date"
                        value={row.date}
                        aria-label={`Row ${row.sourceRowNumber} date`}
                        onChange={(event) => onUpdateRow(row.rowId, { date: event.target.value })}
                        className="h-8 text-xs"
                      />
                      {!row.date && row.rawDate && (
                        <p className="mt-1 text-[11px] text-muted-foreground">Raw: {row.rawDate}</p>
                      )}
                    </TableCell>

                    <TableCell className="align-top space-y-1.5">
                      <Input
                        value={row.description}
                        maxLength={80}
                        aria-label={`Row ${row.sourceRowNumber} description`}
                        onChange={(event) =>
                          onUpdateRow(row.rowId, { description: event.target.value })
                        }
                        placeholder="Description"
                        className="h-8 text-xs"
                      />
                      <Input
                        value={row.notes}
                        maxLength={300}
                        aria-label={`Row ${row.sourceRowNumber} notes or reference`}
                        onChange={(event) => onUpdateRow(row.rowId, { notes: event.target.value })}
                        placeholder="Reference / notes (optional)"
                        className="h-7 text-[11px] text-muted-foreground"
                      />
                    </TableCell>

                    <TableCell className="align-top">
                      <Select
                        value={row.type || "__unset__"}
                        onValueChange={(value) => {
                          const nextType: TransactionType | "" =
                            value === "income" || value === "expense" ? value : "";
                          const nextCategory =
                            nextType && categoriesFor(nextType).includes(row.category)
                              ? row.category
                              : nextType === "income"
                                ? "Other Income"
                                : nextType === "expense"
                                  ? "Others"
                                  : "";
                          onUpdateRow(row.rowId, { type: nextType, category: nextCategory });
                        }}
                      >
                        <SelectTrigger
                          aria-label={`Row ${row.sourceRowNumber} type`}
                          className="h-8 text-xs"
                        >
                          <SelectValue placeholder="Choose" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unset__" disabled>
                            Choose type
                          </SelectItem>
                          <SelectItem value="expense">Expense</SelectItem>
                          <SelectItem value="income">Income</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>

                    <TableCell className="align-top">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        step="0.01"
                        value={row.amount === null ? "" : String(row.amount)}
                        aria-label={`Row ${row.sourceRowNumber} amount`}
                        onChange={(event) => {
                          const raw = event.target.value.trim();
                          const num = raw === "" ? null : Number(raw);
                          onUpdateRow(row.rowId, {
                            amount: num !== null && Number.isFinite(num) ? num : null,
                          });
                        }}
                        className="h-8 text-xs tabular"
                      />
                    </TableCell>

                    <TableCell className="align-top">
                      <Select
                        value={row.currency || "__unset__"}
                        onValueChange={(value) =>
                          onUpdateRow(row.rowId, {
                            currency: value === "__unset__" ? "" : (value as CurrencyCode),
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Row ${row.sourceRowNumber} currency`}
                          className="h-8 text-xs"
                        >
                          <SelectValue placeholder="Curr" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unset__" disabled>
                            Select
                          </SelectItem>
                          {CURRENCY_CODES.map((code) => (
                            <SelectItem key={code} value={code}>
                              {code}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>

                    <TableCell className="align-top">
                      <Select
                        value={row.category || "__unset__"}
                        disabled={!row.type}
                        onValueChange={(value) =>
                          onUpdateRow(row.rowId, {
                            category: value === "__unset__" ? "" : value,
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Row ${row.sourceRowNumber} category`}
                          className="h-8 text-xs"
                        >
                          <SelectValue placeholder="Category" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unset__" disabled>
                            Choose
                          </SelectItem>
                          {categories.map((cat) => (
                            <SelectItem key={cat} value={cat}>
                              {cat}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>

                    <TableCell className="align-top">
                      <Select
                        value={row.paymentMethod || "__unset__"}
                        onValueChange={(value) =>
                          onUpdateRow(row.rowId, {
                            paymentMethod: value === "__unset__" ? "" : value,
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Row ${row.sourceRowNumber} payment method`}
                          className="h-8 text-xs"
                        >
                          <SelectValue placeholder="Method" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unset__" disabled>
                            Choose
                          </SelectItem>
                          {PAYMENT_METHODS.map((method) => (
                            <SelectItem key={method} value={method}>
                              {method}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>

                    {hasBalanceColumn && (
                      <TableCell className="align-top pt-3 text-right text-xs tabular text-muted-foreground">
                        {row.balance || "—"}
                      </TableCell>
                    )}

                    <TableCell className="pr-3 align-top pt-2.5">
                      {hasErrors ? (
                        <div className="space-y-1 text-xs text-destructive">
                          {row.errors.map((err, idx) => (
                            <p key={idx} className="flex items-start gap-1">
                              <AlertCircle className="mt-0.5 size-3 shrink-0" />
                              <span>{err}</span>
                            </p>
                          ))}
                        </div>
                      ) : row.duplicateKind === "existing" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                          <Copy className="size-3" />
                          Duplicate in account
                        </span>
                      ) : row.duplicateKind === "within_file" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                          <Copy className="size-3" />
                          Duplicate in file
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-success/20 bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                          <CheckCircle2 className="size-3" />
                          Ready
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
