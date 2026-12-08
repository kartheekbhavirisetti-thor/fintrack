import { AlertCircle, Loader2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useBudgets, usePreferences } from "@/components/providers";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CURRENCIES,
  formatMoney,
  validateBudget,
  type Budget,
  type BudgetField,
} from "@/lib/finance";

import { FormField } from "./form-field";

type Errors = Partial<Record<BudgetField, string | undefined>>;

function BudgetForm({
  categories,
  budget,
  onDone,
}: {
  categories: string[];
  budget?: Budget | null;
  onDone: () => void;
}) {
  const isEditing = Boolean(budget);
  const { currency } = usePreferences();
  const { addBudget, updateBudget } = useBudgets();

  const [category, setCategory] = useState(budget?.category ?? "");
  const [limit, setLimit] = useState(budget ? String(budget.limit) : "");
  const [errors, setErrors] = useState<Errors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submittingRef = useRef(false);

  const selectableCategories =
    budget && !categories.includes(budget.category) ? [budget.category, ...categories] : categories;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;

    setSubmitError(null);
    const result = validateBudget({
      category,
      limit: limit.trim() === "" ? Number.NaN : Number(limit),
    });

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
    submittingRef.current = true;
    setSubmitting(true);

    try {
      if (budget) {
        await updateBudget(budget.id, result.data);
        toast.success(`${result.data.category} budget updated`);
      } else {
        await addBudget(result.data);
        toast.success(`${result.data.category} budget saved`);
      }
      onDone();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Unable to save budget. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!isEditing && selectableCategories.length === 0) {
    return (
      <>
        <p className="text-sm text-muted-foreground">
          Every spending category already has a monthly budget. You can edit or remove an existing
          budget at any time.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            Close
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="space-y-4">
      {submitError && (
        <div
          role="alert"
          className="flex gap-2.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <p>{submitError}</p>
        </div>
      )}

      <FormField label="Category" htmlFor="budget-category" error={errors.category}>
        <Select
          value={category}
          onValueChange={(next) => {
            setCategory(next);
            if (errors.category) setErrors((prev) => ({ ...prev, category: undefined }));
          }}
          disabled={submitting}
        >
          <SelectTrigger id="budget-category" aria-invalid={!!errors.category}>
            <SelectValue placeholder="Choose a category" />
          </SelectTrigger>
          <SelectContent>
            {selectableCategories.map((item) => (
              <SelectItem key={item} value={item}>
                {item}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      <FormField
        label={`Monthly limit (${currency} · ${CURRENCIES[currency].symbol})`}
        htmlFor="budget-limit"
        error={errors.limit}
      >
        <Input
          id="budget-limit"
          type="number"
          inputMode="decimal"
          min="0.01"
          max="1000000000"
          step="0.01"
          value={limit}
          onChange={(event) => {
            setLimit(event.target.value);
            if (errors.limit) setErrors((prev) => ({ ...prev, limit: undefined }));
          }}
          placeholder="0.00"
          disabled={submitting}
          aria-invalid={!!errors.limit}
        />
      </FormField>

      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin" />
              {isEditing ? "Saving changes..." : "Saving..."}
            </>
          ) : isEditing ? (
            "Save changes"
          ) : (
            "Add budget"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function BudgetDialog({
  open,
  onOpenChange,
  categories,
  budget = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: string[];
  budget?: Budget | null;
}) {
  const isEditing = Boolean(budget);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit budget" : "Add budget"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Adjust the category or monthly spending limit."
              : "Set a monthly spending limit for a category."}
          </DialogDescription>
        </DialogHeader>
        <BudgetForm
          key={budget?.id ?? "new-budget"}
          categories={categories}
          budget={budget}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

export function DeleteBudgetDialog({
  budget,
  open,
  onOpenChange,
}: {
  budget: Budget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { currency } = usePreferences();
  const { deleteBudget } = useBudgets();
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const handleConfirm = async () => {
    if (!budget || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await deleteBudget(budget.id);
      toast.success(`${budget.category} budget deleted`);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to delete budget. Please try again.",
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
          <AlertDialogTitle>Delete budget?</AlertDialogTitle>
          <AlertDialogDescription>
            {budget ? (
              <>
                This will remove the monthly budget of{" "}
                <span className="font-medium text-foreground">
                  {formatMoney(budget.limit, currency)}
                </span>{" "}
                for <span className="font-medium text-foreground">{budget.category}</span>. Your
                transactions will not be affected.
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
