import { ArrowDownLeft, ArrowUpRight, Loader2, Pencil, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useTransactions } from "@/components/providers";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CURRENCIES, formatDate, formatMoney, type Transaction } from "@/lib/finance";
import { cn } from "@/lib/utils";

import { CategoryBadge } from "./category-badge";

export function TransactionDetailDialog({
  transaction,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: {
  transaction: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (transaction: Transaction) => void;
  onDelete?: (transaction: Transaction) => void;
}) {
  if (!transaction) return null;
  const isIncome = transaction.type === "income";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6">{transaction.description}</DialogTitle>
          <DialogDescription>
            {isIncome ? "Income" : "Expense"} recorded on {formatDate(transaction.date)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-baseline justify-between rounded-md border bg-surface/60 px-4 py-3">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              {isIncome ? (
                <ArrowDownLeft className="size-4 text-success" />
              ) : (
                <ArrowUpRight className="size-4 text-muted-foreground" />
              )}
              {isIncome ? "Income" : "Expense"}
            </span>
            <div className="text-right">
              <p
                className={cn(
                  "tabular text-xl font-semibold",
                  isIncome ? "text-success" : "text-foreground",
                )}
              >
                {isIncome ? "+" : "−"}
                {formatMoney(transaction.amount, transaction.currency)}
              </p>
              <p className="text-xs text-muted-foreground">
                {transaction.currency} · {CURRENCIES[transaction.currency].name}
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Category</dt>
              <dd className="mt-1">
                <CategoryBadge category={transaction.category} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <span
                  className={cn(
                    "inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium",
                    transaction.status === "Completed"
                      ? "border-success/20 bg-success/10 text-success"
                      : "border-warning/30 bg-warning/10 text-warning",
                  )}
                >
                  {transaction.status}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Date</dt>
              <dd className="mt-0.5 font-medium text-foreground">{formatDate(transaction.date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Payment method</dt>
              <dd className="mt-0.5 font-medium text-foreground">{transaction.paymentMethod}</dd>
            </div>
          </dl>

          <div className="border-t pt-3">
            <p className="text-xs text-muted-foreground">Notes</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
              {transaction.notes.trim() ? transaction.notes : "No notes added."}
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex gap-2">
            {onEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onEdit(transaction);
                }}
              >
                <Pencil />
                Edit
              </Button>
            )}
            {onDelete && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  onOpenChange(false);
                  onDelete(transaction);
                }}
              >
                <Trash2 />
                Delete
              </Button>
            )}
          </div>
          <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteTransactionDialog({
  transaction,
  open,
  onOpenChange,
}: {
  transaction: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { deleteTransaction } = useTransactions();
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const handleConfirm = async () => {
    if (!transaction || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await deleteTransaction(transaction.id);
      toast.success("Transaction deleted");
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to delete transaction. Please try again.",
      );
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !deleting && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete transaction?</AlertDialogTitle>
          <AlertDialogDescription>
            {transaction ? (
              <>
                This will permanently remove{" "}
                <span className="font-medium text-foreground">{transaction.description}</span> (
                {formatMoney(transaction.amount, transaction.currency)}) from your account.
              </>
            ) : (
              "This action cannot be undone."
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {deleting ? (
              <>
                <Loader2 className="animate-spin" />
                Deleting...
              </>
            ) : (
              "Delete"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
