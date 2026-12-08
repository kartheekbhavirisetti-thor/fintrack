import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Lock,
  RefreshCw,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { FileUploadArea } from "@/components/fintrack/file-upload-area";
import { ImportReviewTable } from "@/components/fintrack/import-review-table";
import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import { EmptyState } from "@/components/fintrack/states";
import { useTransactions } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { StatementImportRow } from "@/lib/database.types";
import {
  CURRENCIES,
  CURRENCY_CODES,
  formatMoney,
  PAYMENT_METHODS,
  type CurrencyCode,
} from "@/lib/finance";
import {
  executeStatementImport,
  fetchUserStatementImports,
  importsQueryKeys,
  StatementImportError,
  type StatementImportErrorCode,
} from "@/lib/imports";
import { pageHead } from "@/lib/seo";
import {
  applyValidationAndDuplicates,
  autoDetectColumnMapping,
  buildReviewRows,
  parseStatementFile,
  reviewRowToTransactionInput,
  type ColumnMapping,
  type DateFormatPreference,
  type ParsedStatementError,
  type ParsedStatementTable,
  type ReviewableImportRow,
} from "@/lib/statement-parser";
import { isSupabaseConfigured } from "@/lib/supabase";
import { transactionsQueryKeys } from "@/lib/transactions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/import")({
  head: () =>
    pageHead(
      "Import Statements",
      "Upload PDF bank statements (or optional CSV/Excel exports) and review transactions before importing into FinTrack.",
    ),
  component: ImportPage,
});

const STEPS = [
  { title: "Upload Statement", text: "Choose a text-based PDF bank statement (or CSV/Excel)." },
  { title: "Preview Data", text: "Verify extracted rows, currency, and date format." },
  {
    title: "Map Columns",
    text: "Confirm date, description, debit/credit, balance, and reference.",
  },
  { title: "Review & Validate", text: "Correct rows and resolve any duplicates before saving." },
  { title: "Confirm Import", text: "Explicitly confirm to save into your FinTrack account." },
] as const;

const FORMATS = [
  {
    icon: FileText,
    name: "PDF Bank Statement",
    ext: ".pdf",
    badge: "Primary",
    text: "Text-based PDFs downloaded directly from your bank. Scanned/image PDFs are detected and rejected cleanly.",
  },
  {
    icon: FileSpreadsheet,
    name: "CSV",
    ext: ".csv",
    badge: "Optional",
    text: "Comma-separated values exported from online banking.",
  },
  {
    icon: FileSpreadsheet,
    name: "Excel workbook",
    ext: ".xlsx",
    badge: "Optional",
    text: "Modern Excel format. The first worksheet is read.",
  },
  {
    icon: FileSpreadsheet,
    name: "Excel 97–2003",
    ext: ".xls",
    badge: "Optional",
    text: "Older Excel format used by some banks.",
  },
] as const;

const UNMAPPED_VALUE = "__none__";

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ImportPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { transactions: existingTransactions } = useTransactions();
  const userId = user?.id ?? null;

  const [step, setStep] = useState<number>(0);
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<ParsedStatementError | null>(null);
  const [parsedTable, setParsedTable] = useState<ParsedStatementTable | null>(null);

  const [statementCurrency, setStatementCurrency] = useState<CurrencyCode | "">("");
  const [dateFormat, setDateFormat] = useState<DateFormatPreference>("auto");
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<string>("Bank Transfer");
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);

  const [reviewRows, setReviewRows] = useState<ReviewableImportRow[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<{
    message: string;
    code: StatementImportErrorCode | null;
    blockBlindRetry: boolean;
    committedCount: number;
  } | null>(null);
  const [completedResult, setCompletedResult] = useState<{
    fileName: string;
    importedCount: number;
    skippedCount: number;
  } | null>(null);

  const importingRef = useRef(false);

  const historyQuery = useQuery<StatementImportRow[], Error>({
    queryKey: userId ? importsQueryKeys.byUser(userId) : importsQueryKeys.all,
    queryFn: () => (userId ? fetchUserStatementImports(userId) : Promise.resolve([])),
    enabled: Boolean(userId && isSupabaseConfigured),
    staleTime: 30_000,
  });

  const resetWorkflow = () => {
    setStep(0);
    setFile(null);
    setParsing(false);
    setParseError(null);
    setParsedTable(null);
    setStatementCurrency("");
    setDateFormat("auto");
    setDefaultPaymentMethod("Bank Transfer");
    setMapping(null);
    setReviewRows([]);
    setConfirmed(false);
    setImportError(null);
    setCompletedResult(null);
  };

  const handleFileSelected = async (candidate: File | null) => {
    setParseError(null);
    setImportError(null);
    setCompletedResult(null);
    setConfirmed(false);

    if (!candidate) {
      resetWorkflow();
      return;
    }

    setFile(candidate);
    setParsing(true);
    try {
      const result = await parseStatementFile(candidate);
      if (!result.ok) {
        setParsedTable(null);
        setParseError(result);
        setStep(0);
        return;
      }

      setParsedTable(result);
      // Pre-fill currency ONLY when explicitly detected in the statement text (never guess!).
      setStatementCurrency(result.detectedCurrency ?? "");
      setDateFormat("auto");
      setMapping(autoDetectColumnMapping(result.headers));
      setStep(1);
    } finally {
      setParsing(false);
    }
  };

  const proceedToReview = () => {
    if (!parsedTable || !mapping) return;
    const rows = buildReviewRows({
      rawRows: parsedTable.rows,
      mapping,
      statementCurrency,
      dateFormat,
      defaultPaymentMethod,
      existingTransactions,
    });
    setReviewRows(rows);
    setConfirmed(false);
    setImportError(null);
    setStep(3);
  };

  const handleUpdateReviewRow = (rowId: string, patch: Partial<ReviewableImportRow>) => {
    setReviewRows((prev) => {
      const updated = prev.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row));
      return applyValidationAndDuplicates(updated, existingTransactions, true);
    });
  };

  const handleToggleReviewRow = (rowId: string, selected: boolean) => {
    setReviewRows((prev) =>
      prev.map((row) =>
        row.rowId === rowId && row.errors.length === 0 ? { ...row, selected } : row,
      ),
    );
  };

  const handleSelectAllReady = () => {
    setReviewRows((prev) =>
      prev.map((row) => ({
        ...row,
        selected: row.errors.length === 0 && row.duplicateKind === "none",
      })),
    );
  };

  const handleDeselectAll = () => {
    setReviewRows((prev) => prev.map((row) => ({ ...row, selected: false })));
  };

  const mappingValid = Boolean(
    mapping &&
    mapping.date !== null &&
    mapping.description !== null &&
    (mapping.debit !== null || mapping.credit !== null || mapping.amount !== null),
  );

  const selectedValidInputs = useMemo(() => {
    const valid = [];
    for (const row of reviewRows) {
      if (!row.selected || row.errors.length > 0) continue;
      const payload = reviewRowToTransactionInput(row);
      if (payload) valid.push(payload);
    }
    return valid;
  }, [reviewRows]);

  const confirmTotalsByCurrency = useMemo(() => {
    const totals = new Map<CurrencyCode, { income: number; expenses: number; count: number }>();
    for (const item of selectedValidInputs) {
      const entry = totals.get(item.currency) ?? { income: 0, expenses: 0, count: 0 };
      if (item.type === "income") entry.income += item.amount;
      else entry.expenses += item.amount;
      entry.count += 1;
      totals.set(item.currency, entry);
    }
    return [...totals.entries()];
  }, [selectedValidInputs]);

  const handleConfirmImport = async () => {
    if (!userId || !file || !confirmed || importingRef.current) return;
    if (importError?.blockBlindRetry) return;
    if (selectedValidInputs.length === 0) return;

    importingRef.current = true;
    setImporting(true);
    setImportError(null);

    const totalRowCount = reviewRows.length;
    const skippedCount = Math.max(0, totalRowCount - selectedValidInputs.length);

    try {
      const result = await executeStatementImport({
        userId,
        file,
        rowsToImport: selectedValidInputs,
        totalRowCount,
        skippedCount,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: transactionsQueryKeys.byUser(userId) }),
        queryClient.invalidateQueries({ queryKey: importsQueryKeys.byUser(userId) }),
      ]);

      setCompletedResult({
        fileName: file.name,
        importedCount: result.importedCount,
        skippedCount: result.skippedCount,
      });
      toast.success(
        `Imported ${result.importedCount} ${result.importedCount === 1 ? "transaction" : "transactions"} from ${file.name}`,
      );
    } catch (error) {
      // Always refresh live transactions and upload history so state never goes stale after an error.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: transactionsQueryKeys.byUser(userId) }),
        queryClient.invalidateQueries({ queryKey: importsQueryKeys.byUser(userId) }),
      ]);

      if (error instanceof StatementImportError) {
        if (error.blockBlindRetry) {
          setConfirmed(false);
        }
        setImportError({
          message: error.message,
          code: error.code,
          blockBlindRetry: error.blockBlindRetry,
          committedCount: error.committedCount,
        });
      } else {
        setImportError({
          message:
            error instanceof Error
              ? error.message
              : "Unable to import statement. Please try again.",
          code: null,
          blockBlindRetry: false,
          committedCount: 0,
        });
      }
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  };

  const renderColumnSelect = (
    id: string,
    label: string,
    field: keyof ColumnMapping,
    required = false,
  ) => {
    if (!parsedTable || !mapping) return null;
    const currentVal = mapping[field];
    return (
      <div className="space-y-1.5">
        <label htmlFor={id} className="text-xs font-medium text-foreground">
          {label} {required && <span className="text-destructive">*</span>}
        </label>
        <Select
          value={currentVal === null ? UNMAPPED_VALUE : String(currentVal)}
          onValueChange={(value) =>
            setMapping((prev) =>
              prev ? { ...prev, [field]: value === UNMAPPED_VALUE ? null : Number(value) } : prev,
            )
          }
        >
          <SelectTrigger id={id} className="h-9 text-sm">
            <SelectValue placeholder="Not mapped" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNMAPPED_VALUE}>Not mapped</SelectItem>
            {parsedTable.headers.map((header, idx) => (
              <SelectItem key={`${header}-${idx}`} value={String(idx)}>
                {header} (Col {idx + 1})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title="Import Statements"
        description="Upload a PDF bank statement (or CSV/Excel) to review and import transactions safely."
        actions={
          file ? (
            <Button type="button" variant="outline" size="sm" onClick={resetWorkflow}>
              Start over
            </Button>
          ) : undefined
        }
      />

      <SectionCard
        title="Import workflow"
        description="Five guided steps from statement to account"
      >
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((stepMeta, index) => {
            const done = index < step || Boolean(completedResult);
            const active = index === step && !completedResult;
            return (
              <li
                key={stepMeta.title}
                aria-current={active ? "step" : undefined}
                className="flex gap-3 lg:flex-col"
              >
                <div className="flex items-center gap-3 lg:w-full">
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
                      done && "border-primary bg-primary text-primary-foreground",
                      active && "border-primary bg-primary-soft text-primary-strong",
                      !done && !active && "bg-card text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="size-4" /> : index + 1}
                  </span>
                  {index < STEPS.length - 1 && (
                    <span
                      className={cn(
                        "hidden h-px flex-1 lg:block",
                        done ? "bg-primary" : "bg-border",
                      )}
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p
                    className={cn(
                      "text-sm font-medium",
                      active || done ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {stepMeta.title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{stepMeta.text}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </SectionCard>

      {/* Step 1: Upload Statement */}
      {step === 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <SectionCard
            title="Upload a bank statement"
            description="PDF statements downloaded from your bank are parsed locally before anything is uploaded."
            className="lg:col-span-2"
          >
            <FileUploadArea
              file={file}
              parsing={parsing}
              onFileChange={(candidate) => void handleFileSelected(candidate)}
            />

            {parseError && (
              <div
                role="alert"
                className={cn(
                  "mt-4 flex gap-3 rounded-md border px-4 py-3 text-sm",
                  parseError.reason === "scanned_pdf"
                    ? "border-warning/40 bg-warning/10 text-foreground"
                    : "border-destructive/30 bg-destructive/10 text-destructive",
                )}
              >
                {parseError.reason === "scanned_pdf" ? (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                ) : (
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                )}
                <div className="space-y-1">
                  <p className="font-medium">
                    {parseError.reason === "scanned_pdf"
                      ? "Scanned or image-based PDF detected"
                      : parseError.reason === "password_protected"
                        ? "Password-protected PDF"
                        : "Could not read statement"}
                  </p>
                  <p className="text-muted-foreground">{parseError.message}</p>
                </div>
              </div>
            )}

            <div className="mt-4 flex gap-2.5 rounded-md border bg-surface px-3 py-2.5 text-xs text-muted-foreground">
              <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
              <p>
                Your statement is extracted locally in your browser for review. When you confirm
                import, the file is saved only inside your private FinTrack storage folder — never
                accessible via public links.
              </p>
            </div>
          </SectionCard>

          <SectionCard title="Supported formats" description="Files up to 10 MB">
            <ul className="space-y-4">
              {FORMATS.map((fmt) => (
                <li key={fmt.ext} className="flex gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
                    <fmt.icon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">
                        {fmt.name}{" "}
                        <span className="font-normal text-muted-foreground">{fmt.ext}</span>
                      </p>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                          fmt.badge === "Primary"
                            ? "bg-primary-soft text-primary-strong"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {fmt.badge}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{fmt.text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-5 border-t pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Before you upload
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                <li>
                  Use digital text-based PDFs downloaded from online banking (not photos/scans).
                </li>
                <li>Unlock password-protected PDFs before uploading.</li>
                <li>Review dates, debit/credit types, and currency before confirming.</li>
              </ul>
            </div>
          </SectionCard>
        </div>
      )}

      {/* Step 2: Preview Data & Statement Settings */}
      {step === 1 && parsedTable && file && (
        <SectionCard
          title="Preview extracted statement data"
          description={`${file.name} · ${parsedTable.format.toUpperCase()}${parsedTable.format === "pdf" ? ` · ${parsedTable.pageCount} ${parsedTable.pageCount === 1 ? "page" : "pages"}` : ""} · ${parsedTable.rows.length} rows detected`}
        >
          <div className="space-y-5">
            {parsedTable.warnings.map((warning, idx) => (
              <div
                key={idx}
                role="status"
                className="flex gap-2.5 rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                <p>{warning}</p>
              </div>
            ))}

            <div className="grid gap-4 rounded-md border bg-surface/60 p-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="import-currency" className="text-xs font-medium text-foreground">
                  Statement currency <span className="text-destructive">*</span>
                </label>
                <Select
                  value={statementCurrency || UNMAPPED_VALUE}
                  onValueChange={(value) =>
                    setStatementCurrency(value === UNMAPPED_VALUE ? "" : (value as CurrencyCode))
                  }
                >
                  <SelectTrigger id="import-currency" className="h-9 bg-card">
                    <SelectValue placeholder="Select statement currency" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNMAPPED_VALUE} disabled>
                      Choose currency
                    </SelectItem>
                    {CURRENCY_CODES.map((code) => (
                      <SelectItem key={code} value={code}>
                        {code} · {CURRENCIES[code].name} ({CURRENCIES[code].symbol})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  {parsedTable.detectedCurrency
                    ? `Detected ${parsedTable.detectedCurrency} in the statement — confirm or adjust.`
                    : "Currency was not explicitly detected. Select the statement's currency."}
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="import-date-format" className="text-xs font-medium text-foreground">
                  Statement date format
                </label>
                <Select
                  value={dateFormat}
                  onValueChange={(value) => setDateFormat(value as DateFormatPreference)}
                >
                  <SelectTrigger id="import-date-format" className="h-9 bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto (flag ambiguous dates)</SelectItem>
                    <SelectItem value="DMY">DD/MM/YYYY (day first)</SelectItem>
                    <SelectItem value="MDY">MM/DD/YYYY (month first)</SelectItem>
                    <SelectItem value="YMD">YYYY-MM-DD (ISO)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Ambiguous numeric dates (like 04/05/2026) are never silently guessed.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="import-method" className="text-xs font-medium text-foreground">
                  Default payment method
                </label>
                <Select value={defaultPaymentMethod} onValueChange={setDefaultPaymentMethod}>
                  <SelectTrigger id="import-method" className="h-9 bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((method) => (
                      <SelectItem key={method} value={method}>
                        {method}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Applied when no method column exists; editable per row later.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-12 pl-3">#</TableHead>
                    {parsedTable.headers.map((header, idx) => (
                      <TableHead key={`${header}-${idx}`}>{header}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsedTable.rows.slice(0, 8).map((row, rowIdx) => (
                    <TableRow key={rowIdx}>
                      <TableCell className="pl-3 text-xs text-muted-foreground">
                        {rowIdx + 1}
                      </TableCell>
                      {parsedTable.headers.map((_h, colIdx) => (
                        <TableCell
                          key={colIdx}
                          className="max-w-56 truncate text-xs text-foreground"
                        >
                          {row[colIdx] || "—"}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {parsedTable.rows.length > 8 && (
              <p className="text-xs text-muted-foreground">
                Showing first 8 of {parsedTable.rows.length} extracted rows.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={resetWorkflow}>
                <ArrowLeft />
                Choose different file
              </Button>
              <Button type="button" onClick={() => setStep(2)}>
                Continue to column mapping
                <ArrowRight />
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Step 3: Map Columns */}
      {step === 2 && parsedTable && mapping && (
        <SectionCard
          title="Map statement columns"
          description="Match the extracted columns to transaction fields. Use either Debit & Credit columns or a single Amount column."
        >
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {renderColumnSelect("map-date", "Transaction Date", "date", true)}
              {renderColumnSelect("map-desc", "Description / Narration", "description", true)}
              {renderColumnSelect("map-debit", "Debit / Withdrawal (Expense)", "debit")}
              {renderColumnSelect("map-credit", "Credit / Deposit (Income)", "credit")}
              {renderColumnSelect("map-amount", "Single Amount (if no Debit/Credit)", "amount")}
              {renderColumnSelect("map-type", "Type / Dr-Cr (optional)", "type")}
              {renderColumnSelect("map-balance", "Balance (optional)", "balance")}
              {renderColumnSelect("map-reference", "Reference / UTR No. (optional)", "reference")}
              {renderColumnSelect("map-currency", "Currency column (optional)", "currency")}
            </div>

            {!mappingValid && (
              <div
                role="alert"
                className="flex gap-2.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <p>
                  Map at least <strong>Date</strong>, <strong>Description</strong>, and either{" "}
                  <strong>Debit / Credit</strong> or <strong>Amount</strong> to continue.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                <ArrowLeft />
                Back to preview
              </Button>
              <Button type="button" disabled={!mappingValid} onClick={proceedToReview}>
                Review extracted transactions
                <ArrowRight />
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Step 4: Review, Edit & Deduplicate */}
      {step === 3 && (
        <SectionCard
          title="Review, edit, and validate transactions"
          description="Correct any extraction issues, verify dates and types, and review detected duplicates before importing."
        >
          <div className="space-y-5">
            <ImportReviewTable
              rows={reviewRows}
              onUpdateRow={handleUpdateReviewRow}
              onToggleRow={handleToggleReviewRow}
              onSelectAllReady={handleSelectAllReady}
              onDeselectAll={handleDeselectAll}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                <ArrowLeft />
                Back to column mapping
              </Button>
              <Button
                type="button"
                disabled={selectedValidInputs.length === 0}
                onClick={() => {
                  setConfirmed(false);
                  setImportError(null);
                  setStep(4);
                }}
              >
                Continue to confirmation ({selectedValidInputs.length})
                <ArrowRight />
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Step 5: Explicit Confirmation & Import */}
      {step === 4 && file && (
        <SectionCard
          title={completedResult ? "Import complete" : "Confirm statement import"}
          description={
            completedResult
              ? `${completedResult.fileName} has been processed.`
              : "Review the final totals below and explicitly confirm before saving to your account."
          }
        >
          {completedResult ? (
            <div className="space-y-5">
              <div className="flex gap-3 rounded-md border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <p className="font-medium">
                    Successfully imported {completedResult.importedCount}{" "}
                    {completedResult.importedCount === 1 ? "transaction" : "transactions"}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {completedResult.skippedCount} skipped. Your Dashboard, Transactions, Analytics,
                    and Budgets have been refreshed automatically.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to="/transactions">View Transactions</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/">Open Dashboard</Link>
                </Button>
                <Button type="button" variant="ghost" onClick={resetWorkflow}>
                  Import another statement
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {importError && (
                <div
                  role="alert"
                  className={cn(
                    "space-y-3 rounded-md border px-4 py-3 text-sm",
                    importError.code === "status_update_failed"
                      ? "border-warning/40 bg-warning/10 text-foreground"
                      : "border-destructive/30 bg-destructive/10 text-destructive",
                  )}
                >
                  <div className="flex gap-2.5">
                    {importError.code === "status_update_failed" ? (
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                    ) : (
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    )}
                    <div className="space-y-1">
                      <p className="font-medium">
                        {importError.code === "status_update_failed"
                          ? "Transactions saved — history status update incomplete"
                          : importError.code === "partial_rollback_failed"
                            ? "Partial import recovery required"
                            : "Statement import failed"}
                      </p>
                      <p
                        className={
                          importError.code === "status_update_failed"
                            ? "text-muted-foreground"
                            : undefined
                        }
                      >
                        {importError.message}
                      </p>
                    </div>
                  </div>

                  {importError.blockBlindRetry && (
                    <div className="flex flex-wrap gap-2 pl-6">
                      <Button asChild size="sm" variant="outline">
                        <Link to="/transactions">View Transactions</Link>
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={resetWorkflow}>
                        Start over
                      </Button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-md border bg-surface/60 p-4">
                  <p className="text-xs text-muted-foreground">Statement file</p>
                  <p className="mt-1 truncate text-sm font-semibold text-foreground">{file.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatFileSize(file.size)} · Private storage
                  </p>
                </div>
                <div className="rounded-md border bg-surface/60 p-4">
                  <p className="text-xs text-muted-foreground">Transactions to import</p>
                  <p className="tabular mt-1 text-xl font-semibold text-primary-strong">
                    {selectedValidInputs.length}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Of {reviewRows.length} extracted rows
                  </p>
                </div>
                <div className="rounded-md border bg-surface/60 p-4">
                  <p className="text-xs text-muted-foreground">Rows skipped</p>
                  <p className="tabular mt-1 text-xl font-semibold text-foreground">
                    {Math.max(0, reviewRows.length - selectedValidInputs.length)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Duplicates, invalid, or deselected
                  </p>
                </div>
              </div>

              {confirmTotalsByCurrency.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {confirmTotalsByCurrency.map(([code, totals]) => (
                    <div key={code} className="rounded-md border bg-card p-3.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-foreground">
                        <span>
                          {code} · {CURRENCIES[code].name}
                        </span>
                        <span className="text-muted-foreground">{totals.count} rows</span>
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-2">
                        <div>
                          <dt className="text-muted-foreground">Income (Credits)</dt>
                          <dd className="tabular mt-0.5 font-medium text-success">
                            {formatMoney(totals.income, code)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Expenses (Debits)</dt>
                          <dd className="tabular mt-0.5 font-medium text-foreground">
                            {formatMoney(totals.expenses, code)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              )}

              <label
                className={cn(
                  "flex items-start gap-3 rounded-md border bg-surface/50 p-3.5 text-sm",
                  importError?.blockBlindRetry ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                )}
              >
                <Checkbox
                  checked={confirmed}
                  disabled={importing || Boolean(importError?.blockBlindRetry)}
                  onCheckedChange={(checked) => setConfirmed(checked === true)}
                  className="mt-0.5"
                />
                <span className="text-foreground">
                  I have reviewed the extracted dates, descriptions, transaction types, amounts, and
                  currency, and confirm I want to save these{" "}
                  <strong>{selectedValidInputs.length}</strong>{" "}
                  {selectedValidInputs.length === 1 ? "transaction" : "transactions"} to my FinTrack
                  account.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={importing || Boolean(importError?.blockBlindRetry)}
                  onClick={() => setStep(3)}
                >
                  <ArrowLeft />
                  Back to review
                </Button>
                <Button
                  type="button"
                  disabled={
                    !confirmed ||
                    importing ||
                    selectedValidInputs.length === 0 ||
                    Boolean(importError?.blockBlindRetry)
                  }
                  onClick={() => void handleConfirmImport()}
                >
                  {importing ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Uploading &amp; importing...
                    </>
                  ) : importError?.blockBlindRetry ? (
                    "Retry disabled — review saved transactions first"
                  ) : (
                    `Confirm & Import (${selectedValidInputs.length})`
                  )}
                </Button>
              </div>
            </div>
          )}
        </SectionCard>
      )}

      {/* Live Upload History */}
      <SectionCard
        title="Upload history"
        description="Statements imported into your private FinTrack account"
        contentClassName="p-0"
        action={
          historyQuery.error ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void historyQuery.refetch()}
            >
              <RefreshCw />
              Retry
            </Button>
          ) : undefined
        }
      >
        {historyQuery.isPending ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Skeleton key={idx} className="h-10 w-full" />
            ))}
          </div>
        ) : historyQuery.error ? (
          <div className="p-5 text-sm text-destructive">{historyQuery.error.message}</div>
        ) : (historyQuery.data ?? []).length === 0 ? (
          <EmptyState
            icon={History}
            title="No statements imported yet"
            description="Imported PDF, CSV, and Excel statements will be listed here with their date, row count, and status."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">File</TableHead>
                  <TableHead>Uploaded</TableHead>
                  <TableHead className="text-right">Rows</TableHead>
                  <TableHead className="text-right">Imported</TableHead>
                  <TableHead className="text-right">Skipped</TableHead>
                  <TableHead className="pr-5 text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(historyQuery.data ?? []).map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="max-w-64 pl-5">
                      <p className="truncate font-medium text-foreground">{item.file_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatFileSize(item.file_size_bytes)}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {format(parseISO(item.created_at), "d MMM yyyy, HH:mm")}
                    </TableCell>
                    <TableCell className="tabular text-right">{item.row_count}</TableCell>
                    <TableCell className="tabular text-right font-medium text-success">
                      {item.imported_count}
                    </TableCell>
                    <TableCell className="tabular text-right text-muted-foreground">
                      {item.skipped_count}
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <span
                        className={cn(
                          "inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium capitalize",
                          item.status === "completed"
                            ? "border-success/20 bg-success/10 text-success"
                            : item.status === "failed"
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : "border-warning/30 bg-warning/10 text-warning",
                        )}
                      >
                        {item.status}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    </>
  );
}
