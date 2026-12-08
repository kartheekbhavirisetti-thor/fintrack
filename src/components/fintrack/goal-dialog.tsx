import { differenceInCalendarDays, parseISO } from "date-fns";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Pencil,
  Target,
  Trash2,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useGoals, usePreferences } from "@/components/providers";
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
  CURRENCIES,
  formatDate,
  formatMoney,
  getTodayISO,
  progressPercent,
  validateGoal,
  type Goal,
  type GoalField,
} from "@/lib/finance";

import { ProgressBar } from "./budget-card";
import { FormField } from "./form-field";

type GoalErrors = Partial<Record<GoalField, string | undefined>>;

function GoalForm({ goal, onDone }: { goal?: Goal | null; onDone: () => void }) {
  const isEditing = Boolean(goal);
  const { currency } = usePreferences();
  const { addGoal, updateGoal } = useGoals();

  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(goal.target) : "");
  const [current, setCurrent] = useState(goal ? String(goal.current) : "0");
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [errors, setErrors] = useState<GoalErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const today = getTodayISO();

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;

    setSubmitError(null);
    const result = validateGoal(
      {
        name,
        target: target.trim() === "" ? Number.NaN : Number(target),
        current: current.trim() === "" ? 0 : Number(current),
        targetDate,
      },
      { allowPastTargetDate: isEditing, today },
    );

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
    submittingRef.current = true;
    setSubmitting(true);

    try {
      if (goal) {
        await updateGoal(goal.id, result.data);
        toast.success(`"${result.data.name}" updated`);
      } else {
        await addGoal(result.data);
        toast.success(`"${result.data.name}" saved`);
      }
      onDone();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Unable to save savings goal. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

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

      <FormField label="Goal name" htmlFor="goal-name" error={errors.name}>
        <Input
          id="goal-name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
          }}
          placeholder="e.g. Emergency fund"
          maxLength={60}
          disabled={submitting}
          aria-invalid={!!errors.name}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label={`Target amount (${CURRENCIES[currency].symbol})`}
          htmlFor="goal-target"
          error={errors.target}
        >
          <Input
            id="goal-target"
            type="number"
            inputMode="decimal"
            min="0.01"
            max="1000000000"
            step="0.01"
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
              if (errors.target) setErrors((prev) => ({ ...prev, target: undefined }));
            }}
            placeholder="0.00"
            disabled={submitting}
            aria-invalid={!!errors.target}
          />
        </FormField>

        <FormField
          label={`Current saved (${CURRENCIES[currency].symbol})`}
          htmlFor="goal-current"
          error={errors.current}
        >
          <Input
            id="goal-current"
            type="number"
            inputMode="decimal"
            min="0"
            max="1000000000"
            step="0.01"
            value={current}
            onChange={(event) => {
              setCurrent(event.target.value);
              if (errors.current) setErrors((prev) => ({ ...prev, current: undefined }));
            }}
            placeholder="0.00"
            disabled={submitting}
            aria-invalid={!!errors.current}
          />
        </FormField>
      </div>

      <FormField label="Target date" htmlFor="goal-date" error={errors.targetDate}>
        <Input
          id="goal-date"
          type="date"
          min={isEditing ? undefined : today}
          value={targetDate}
          onChange={(event) => {
            setTargetDate(event.target.value);
            if (errors.targetDate) setErrors((prev) => ({ ...prev, targetDate: undefined }));
          }}
          disabled={submitting}
          aria-invalid={!!errors.targetDate}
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
            "Add goal"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function GoalDialog({
  open,
  onOpenChange,
  goal = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goal?: Goal | null;
}) {
  const isEditing = Boolean(goal);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit savings goal" : "Add savings goal"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update your goal target, saved progress, or target date."
              : "Name what you are saving for and set your target amount and date."}
          </DialogDescription>
        </DialogHeader>
        <GoalForm key={goal?.id ?? "new-goal"} goal={goal} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

export function GoalDetailDialog({
  goal,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: {
  goal: Goal | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (goal: Goal) => void;
  onDelete?: (goal: Goal) => void;
}) {
  const { currency } = usePreferences();

  if (!goal) return null;

  const percent = progressPercent(goal.current, goal.target);
  const remaining = Math.max(0, goal.target - goal.current);
  const reached = goal.target > 0 && goal.current >= goal.target;
  const daysLeft = differenceInCalendarDays(parseISO(goal.targetDate), parseISO(getTodayISO()));
  const formatAmount = (value: number) => formatMoney(value, currency);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            {reached ? (
              <CheckCircle2 className="size-4 text-success" />
            ) : (
              <Target className="size-4 text-primary-strong" />
            )}
            <span className="truncate">{goal.name}</span>
          </DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            Target date {formatDate(goal.targetDate)}
            {daysLeft > 0
              ? ` · ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`
              : daysLeft === 0
                ? " · Due today"
                : ` · Target date passed (${Math.abs(daysLeft)}d ago)`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-md border bg-surface/60 p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-muted-foreground">Progress</span>
              <span className="tabular text-lg font-semibold text-primary-strong">{percent}%</span>
            </div>
            <div className="mt-2.5">
              <ProgressBar percent={percent} label={`${goal.name} progress`} />
            </div>
          </div>

          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Saved</dt>
              <dd className="tabular mt-0.5 font-semibold text-foreground">
                {formatAmount(goal.current)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Target</dt>
              <dd className="tabular mt-0.5 font-semibold text-foreground">
                {formatAmount(goal.target)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Remaining</dt>
              <dd className="tabular mt-0.5 font-semibold text-foreground">
                {reached ? "Reached" : formatAmount(remaining)}
              </dd>
            </div>
          </dl>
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
                  onEdit(goal);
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
                  onDelete(goal);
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

export function DeleteGoalDialog({
  goal,
  open,
  onOpenChange,
}: {
  goal: Goal | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { currency } = usePreferences();
  const { deleteGoal } = useGoals();
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const handleConfirm = async () => {
    if (!goal || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await deleteGoal(goal.id);
      toast.success(`"${goal.name}" deleted`);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to delete savings goal. Please try again.",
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
          <AlertDialogTitle>Delete savings goal?</AlertDialogTitle>
          <AlertDialogDescription>
            {goal ? (
              <>
                This will permanently remove{" "}
                <span className="font-medium text-foreground">{goal.name}</span> (target{" "}
                {formatMoney(goal.target, currency)}).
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
