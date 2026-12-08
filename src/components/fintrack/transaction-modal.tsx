import { AlertCircle, Loader2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { usePreferences, useTransactions } from "@/components/providers";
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
import { Textarea } from "@/components/ui/textarea";
import {
  categoriesFor,
  CURRENCIES,
  CURRENCY_CODES,
  getTodayISO,
  PAYMENT_METHODS,
  TRANSACTION_STATUSES,
  validateTransaction,
  type Transaction,
  type TransactionField,
  type TransactionStatus,
  type TransactionType,
} from "@/lib/finance";
import { cn } from "@/lib/utils";

import { FormField } from "./form-field";

type Errors = Partial<Record<TransactionField, string | undefined>>;

function TransactionForm({
  defaultType,
  transaction,
  onDone,
}: {
  defaultType: TransactionType;
  transaction?: Transaction | null;
  onDone: () => void;
}) {
  const isEditing = Boolean(transaction);
  const { currency: preferredCurrency } = usePreferences();
  const { addTransaction, updateTransaction } = useTransactions();

  const [type, setType] = useState<TransactionType>(transaction?.type ?? defaultType);
  const [description, setDescription] = useState(transaction?.description ?? "");
  const [amount, setAmount] = useState(transaction ? String(transaction.amount) : "");
  const [currency, setCurrency] = useState<string>(transaction?.currency ?? preferredCurrency);
  const [category, setCategory] = useState(transaction?.category ?? "");
  const [date, setDate] = useState(transaction?.date ?? getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState(transaction?.paymentMethod ?? "");
  const [status, setStatus] = useState<TransactionStatus>(transaction?.status ?? "Completed");
  const [notes, setNotes] = useState(transaction?.notes ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Ref guard prevents duplicate database inserts/updates from rapid double-clicks.
  const submittingRef = useRef(false);

  const changeType = (next: TransactionType) => {
    setType(next);
    if (!categoriesFor(next).includes(category)) {
      setCategory("");
    }
    if (errors.category) setErrors((prev) => ({ ...prev, category: undefined }));
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;

    setSubmitError(null);
    const result = validateTransaction({
      description,
      amount: amount.trim() === "" ? Number.NaN : Number(amount),
      currency,
      type,
      category,
      date,
      paymentMethod,
      status,
      notes,
    });

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
    submittingRef.current = true;
    setSubmitting(true);

    try {
      if (transaction) {
        await updateTransaction(transaction.id, result.data);
        toast.success("Transaction updated");
      } else {
        await addTransaction(result.data);
        toast.success(`${result.data.type === "income" ? "Income" : "Expense"} saved`);
      }
      onDone();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Unable to save transaction. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const availableCategories = categoriesFor(type);
  const paymentMethodOptions =
    paymentMethod && !(PAYMENT_METHODS as readonly string[]).includes(paymentMethod)
      ? [paymentMethod, ...PAYMENT_METHODS]
      : [...PAYMENT_METHODS];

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

      <div
        role="radiogroup"
        aria-label="Transaction type"
        className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1"
      >
        {(["expense", "income"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={type === option}
            disabled={submitting}
            onClick={() => changeType(option)}
            className={cn(
              "cursor-pointer rounded-sm px-3 py-1.5 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-60",
              type === option
                ? "bg-card text-foreground shadow-card"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option === "income" ? "Income" : "Expense"}
          </button>
        ))}
      </div>

      <FormField label="Description" htmlFor="tx-description" error={errors.description}>
        <Input
          id="tx-description"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            if (errors.description) setErrors((prev) => ({ ...prev, description: undefined }));
          }}
          placeholder={type === "income" ? "e.g. Monthly salary" : "e.g. Groceries"}
          maxLength={80}
          disabled={submitting}
          aria-invalid={!!errors.description}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9.5rem]">
        <FormField label="Amount" htmlFor="tx-amount" error={errors.amount}>
          <Input
            id="tx-amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            max="1000000000"
            step="0.01"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
            }}
            placeholder="0.00"
            disabled={submitting}
            aria-invalid={!!errors.amount}
          />
        </FormField>
        <FormField label="Currency" htmlFor="tx-currency" error={errors.currency}>
          <Select value={currency} onValueChange={setCurrency} disabled={submitting}>
            <SelectTrigger id="tx-currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCY_CODES.map((code) => (
                <SelectItem key={code} value={code}>
                  {code} · {CURRENCIES[code].symbol}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Category" htmlFor="tx-category" error={errors.category}>
          <Select
            value={category}
            onValueChange={(next) => {
              setCategory(next);
              if (errors.category) setErrors((prev) => ({ ...prev, category: undefined }));
            }}
            disabled={submitting}
          >
            <SelectTrigger id="tx-category" aria-invalid={!!errors.category}>
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
            <SelectContent>
              {availableCategories.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Date" htmlFor="tx-date" error={errors.date}>
          <Input
            id="tx-date"
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              if (errors.date) setErrors((prev) => ({ ...prev, date: undefined }));
            }}
            disabled={submitting}
            aria-invalid={!!errors.date}
          />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Payment method" htmlFor="tx-method" error={errors.paymentMethod}>
          <Select
            value={paymentMethod}
            onValueChange={(next) => {
              setPaymentMethod(next);
              if (errors.paymentMethod) {
                setErrors((prev) => ({ ...prev, paymentMethod: undefined }));
              }
            }}
            disabled={submitting}
          >
            <SelectTrigger id="tx-method" aria-invalid={!!errors.paymentMethod}>
              <SelectValue placeholder="Choose a payment method" />
            </SelectTrigger>
            <SelectContent>
              {paymentMethodOptions.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        <FormField label="Status" htmlFor="tx-status" error={errors.status}>
          <Select
            value={status}
            onValueChange={(next) => setStatus(next as TransactionStatus)}
            disabled={submitting}
          >
            <SelectTrigger id="tx-status" aria-invalid={!!errors.status}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TRANSACTION_STATUSES.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>

      <FormField
        label="Notes (optional)"
        htmlFor="tx-notes"
        hint={`${notes.length}/300 characters`}
        error={errors.notes}
      >
        <Textarea
          id="tx-notes"
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
            if (errors.notes) setErrors((prev) => ({ ...prev, notes: undefined }));
          }}
          rows={2}
          maxLength={300}
          disabled={submitting}
          placeholder="Anything worth remembering"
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
            `Add ${type === "income" ? "income" : "expense"}`
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TransactionModal({
  open,
  onOpenChange,
  defaultType = "expense",
  transaction = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultType?: TransactionType;
  transaction?: Transaction | null;
}) {
  const isEditing = Boolean(transaction);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit transaction" : "Add transaction"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update the transaction details below and save your changes."
              : "Record an income or expense with its category, payment method, and status."}
          </DialogDescription>
        </DialogHeader>
        {/* Key resets form fields cleanly when switching between create and edit targets. */}
        <TransactionForm
          key={transaction?.id ?? `new-${defaultType}`}
          defaultType={defaultType}
          transaction={transaction}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
