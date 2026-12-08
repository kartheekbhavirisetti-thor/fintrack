import { ArrowDownLeft, ArrowUpRight, Eye, Pencil, ReceiptText, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatMoney, type Transaction } from "@/lib/finance";
import { cn } from "@/lib/utils";

import { CategoryBadge } from "./category-badge";
import { EmptyState } from "./states";

function TypeLabel({ type }: { type: Transaction["type"] }) {
  const income = type === "income";
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      {income ? (
        <ArrowDownLeft className="size-3.5 text-success" />
      ) : (
        <ArrowUpRight className="size-3.5" />
      )}
      {income ? "Income" : "Expense"}
    </span>
  );
}

function StatusBadge({ transaction }: { transaction: Transaction }) {
  const label = transaction.unsaved ? "Not saved" : transaction.status;
  const tone = transaction.unsaved
    ? "border-border bg-surface text-muted-foreground"
    : transaction.status === "Completed"
      ? "border-success/20 bg-success/10 text-success"
      : "border-warning/30 bg-warning/10 text-warning";
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium",
        tone,
      )}
    >
      {label}
    </span>
  );
}

function Amount({ transaction }: { transaction: Transaction }) {
  const income = transaction.type === "income";
  return (
    <div className="inline-flex flex-col items-end">
      <span
        className={cn(
          "tabular whitespace-nowrap font-medium",
          income ? "text-success" : "text-foreground",
        )}
      >
        {income ? "+" : "−"}
        {formatMoney(transaction.amount, transaction.currency)}
      </span>
      <span className="text-[11px] font-normal text-muted-foreground">{transaction.currency}</span>
    </div>
  );
}

function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading transactions" className="divide-y">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-44 max-w-full" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="hidden h-5 w-20 sm:block" />
          <Skeleton className="hidden h-4 w-24 md:block" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

export function TransactionTable({
  transactions,
  loading = false,
  emptyTitle = "No transactions found",
  emptyDescription = "Try a different search or filter, or add a transaction.",
  emptyAction,
  onView,
  onEdit,
  onDelete,
}: {
  transactions: Transaction[];
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onView?: (transaction: Transaction) => void;
  onEdit?: (transaction: Transaction) => void;
  onDelete?: (transaction: Transaction) => void;
}) {
  if (loading) {
    return <TableSkeleton />;
  }

  if (transactions.length === 0) {
    return (
      <EmptyState
        icon={ReceiptText}
        title={emptyTitle}
        description={emptyDescription}
        {...(emptyAction ? { action: emptyAction } : {})}
      />
    );
  }

  const hasActions = Boolean(onView || onEdit || onDelete);

  return (
    <>
      {/* Phones: stacked rows, so nothing scrolls sideways. */}
      <ul className="divide-y md:hidden">
        {transactions.map((t) => (
          <li
            key={t.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-4 py-3"
          >
            {onView ? (
              <button
                type="button"
                onClick={() => onView(t)}
                className="cursor-pointer truncate text-left text-sm font-medium text-foreground hover:text-primary-strong"
              >
                {t.description}
              </button>
            ) : (
              <p className="truncate text-sm font-medium text-foreground">{t.description}</p>
            )}
            <div className="text-right text-sm">
              <Amount transaction={t} />
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <CategoryBadge category={t.category} />
              <span className="text-xs text-muted-foreground">{formatDate(t.date)}</span>
              <span className="text-xs text-muted-foreground">· {t.paymentMethod}</span>
            </div>
            <div className="flex items-center justify-end gap-1">
              <StatusBadge transaction={t} />
            </div>
            {hasActions && (
              <div className="col-span-2 mt-1 flex items-center justify-end gap-1 border-t border-border/60 pt-2">
                {onView && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => onView(t)}
                  >
                    <Eye className="size-3.5" />
                    View
                  </Button>
                )}
                {onEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => onEdit(t)}
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                )}
                {onDelete && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => onDelete(t)}
                  >
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-5">Description</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className={cn("text-right", !hasActions && "pr-5")}>Status</TableHead>
              {hasActions && <TableHead className="pr-5 text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {transactions.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="max-w-64 pl-5">
                  {onView ? (
                    <button
                      type="button"
                      onClick={() => onView(t)}
                      className="block max-w-full cursor-pointer truncate text-left font-medium text-foreground transition-colors hover:text-primary-strong"
                    >
                      {t.description}
                    </button>
                  ) : (
                    <p className="truncate font-medium text-foreground">{t.description}</p>
                  )}
                  <p className="truncate text-xs text-muted-foreground">{t.paymentMethod}</p>
                </TableCell>
                <TableCell>
                  <CategoryBadge category={t.category} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {formatDate(t.date)}
                </TableCell>
                <TableCell>
                  <TypeLabel type={t.type} />
                </TableCell>
                <TableCell className="text-right">
                  <Amount transaction={t} />
                </TableCell>
                <TableCell className={cn("text-right", !hasActions && "pr-5")}>
                  <StatusBadge transaction={t} />
                </TableCell>
                {hasActions && (
                  <TableCell className="pr-5 text-right">
                    <div className="inline-flex items-center justify-end gap-1">
                      {onView && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={`View ${t.description}`}
                          onClick={() => onView(t)}
                        >
                          <Eye className="size-4" />
                        </Button>
                      )}
                      {onEdit && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={`Edit ${t.description}`}
                          onClick={() => onEdit(t)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                      )}
                      {onDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          aria-label={`Delete ${t.description}`}
                          onClick={() => onDelete(t)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
