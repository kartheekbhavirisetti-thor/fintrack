import { FileSpreadsheet, FileText, Loader2, UploadCloud, X } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  ACCEPTED_EXTENSIONS,
  ACCEPTED_MIME_TYPES,
  detectStatementFormat,
  validateStatementFile,
} from "@/lib/statement-parser";
import { cn } from "@/lib/utils";

const MAX_SIZE_MB = 10;

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function FileUploadArea({
  file,
  parsing = false,
  onFileChange,
}: {
  file: File | null;
  parsing?: boolean;
  onFileChange: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = (candidate: File | undefined) => {
    if (!candidate) return;
    const problem = validateStatementFile(candidate);
    setError(problem);
    onFileChange(problem ? null : candidate);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (parsing) return;
    accept(event.dataTransfer.files[0]);
  };

  const isPdf = file ? detectStatementFormat(file.name) === "pdf" : false;

  return (
    <div className="space-y-3">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!parsing) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors",
          dragging ? "border-primary bg-primary-soft" : "border-border bg-surface",
          parsing && "opacity-75",
        )}
      >
        <span className="flex size-12 items-center justify-center rounded-md border bg-card text-primary shadow-card">
          {parsing ? (
            <Loader2 className="size-6 animate-spin" />
          ) : (
            <UploadCloud className="size-6" />
          )}
        </span>
        <p className="mt-4 text-sm font-medium text-foreground">
          {parsing
            ? "Reading your bank statement locally..."
            : "Drag and drop your PDF bank statement here"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Text-based PDF (recommended) · Also supports CSV, XLSX, XLS · up to {MAX_SIZE_MB} MB
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-5 bg-card"
          disabled={parsing}
          onClick={() => inputRef.current?.click()}
        >
          {parsing ? "Extracting..." : "Choose statement file"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={[...ACCEPTED_EXTENSIONS, ...ACCEPTED_MIME_TYPES].join(",")}
          className="sr-only"
          aria-label="Choose a bank statement file"
          disabled={parsing}
          onChange={(event) => {
            accept(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {file && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md border bg-card px-4 py-3">
          <span className="flex size-9 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
            {isPdf ? <FileText className="size-4" /> : <FileSpreadsheet className="size-4" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
            <p className="text-xs text-muted-foreground">
              {formatSize(file.size)} ·{" "}
              {parsing
                ? "Reading file..."
                : "Parsed locally in your browser — not uploaded until you confirm"}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove file"
            disabled={parsing}
            onClick={() => {
              setError(null);
              onFileChange(null);
            }}
          >
            <X />
          </Button>
        </div>
      )}
    </div>
  );
}
