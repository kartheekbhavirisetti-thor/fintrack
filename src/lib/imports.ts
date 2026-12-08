import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, StatementImportRow } from "@/lib/database.types";
import { validateTransaction, type TransactionInput } from "@/lib/finance";
import { detectStatementFormat, validateStatementFile } from "@/lib/statement-parser";
import { buildStatementStoragePath, getSupabaseClient, STATEMENTS_BUCKET } from "@/lib/supabase";

export const importsQueryKeys = {
  all: ["statement_imports"] as const,
  byUser: (userId: string) => ["statement_imports", userId] as const,
};

/**
 * Single-request batch size for PostgREST inserts.
 * Standard bank statements fit in a single request and therefore execute in one atomic PostgreSQL transaction.
 */
export const INSERT_CHUNK_SIZE = 1000;

export type StatementImportErrorCode =
  | "validation_error"
  | "storage_upload_failed"
  | "metadata_insert_failed"
  | "rolled_back"
  | "partial_rollback_failed"
  | "status_update_failed";

export class StatementImportError extends Error {
  readonly code: StatementImportErrorCode;
  readonly blockBlindRetry: boolean;
  readonly committedCount: number;
  readonly importId: string | null;

  constructor(
    code: StatementImportErrorCode,
    message: string,
    options?: {
      blockBlindRetry?: boolean;
      committedCount?: number;
      importId?: string | null;
    },
  ) {
    super(message);
    this.name = "StatementImportError";
    this.code = code;
    this.blockBlindRetry = options?.blockBlindRetry ?? false;
    this.committedCount = options?.committedCount ?? 0;
    this.importId = options?.importId ?? null;
  }
}

const ALLOWED_CSV_MIMES = new Set(["text/csv", "application/csv", "text/plain"]);

/**
 * Normalizes empty or generic browser MIME types (such as `application/octet-stream`)
 * to the canonical MIME type allowed by the Supabase Storage bucket based on the validated extension.
 */
export function resolveStatementContentType(file: Pick<File, "name" | "type">): string {
  const fmt = detectStatementFormat(file.name);
  const rawType = file.type.trim().toLowerCase();
  const isGenericOrEmpty = !rawType || rawType === "application/octet-stream";

  switch (fmt) {
    case "pdf":
      return "application/pdf";
    case "csv":
      return !isGenericOrEmpty && ALLOWED_CSV_MIMES.has(rawType) ? rawType : "text/csv";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "xls":
      return "application/vnd.ms-excel";
    default:
      return isGenericOrEmpty ? "application/octet-stream" : rawType.slice(0, 120);
  }
}

/** Translates Supabase Storage and PostgreSQL import errors into clear user messages. */
export function formatImportError(error: unknown, isPdf = false): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "object" &&
          error !== null &&
          "message" in error &&
          typeof (error as { message: unknown }).message === "string"
        ? (error as { message: string }).message
        : "";

  const normalized = raw.toLowerCase();

  if (
    isPdf &&
    (normalized.includes("mime") ||
      normalized.includes("row-level security") ||
      normalized.includes("violates") ||
      normalized.includes("not allowed"))
  ) {
    return "Your Supabase private Storage bucket currently only allows CSV/Excel uploads. Add 'application/pdf' and the 'pdf' extension to your statements bucket policy in Supabase Dashboard to enable PDF storage uploads.";
  }
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "You do not have permission to upload or import this statement. Please sign in again.";
  }
  if (normalized.includes("jwt expired") || normalized.includes("not authenticated")) {
    return "Your session has expired. Please sign in again.";
  }
  if (normalized.includes("payload too large") || normalized.includes("file_size_limit")) {
    return "This statement file exceeds the 10 MB storage limit.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Unable to reach Supabase right now. Check your connection and try again.";
  }

  return raw || "Unable to complete the statement import. Please try again.";
}

/** Fetches the signed-in user's statement import history, newest first. */
export async function fetchUserStatementImports(
  userId: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<StatementImportRow[]> {
  const uid = userId.trim();
  if (!uid) {
    throw new Error("You must be signed in to view statement upload history.");
  }

  const { data, error } = await client
    .from("statement_imports")
    .select("*")
    .eq("user_id", uid)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(formatImportError(error));
  }

  return data ?? [];
}

export interface ExecuteStatementImportParams {
  userId: string;
  file: File;
  rowsToImport: TransactionInput[];
  totalRowCount: number;
  skippedCount: number;
  /** Optional override for batch size (clamped to 1..INSERT_CHUNK_SIZE). */
  chunkSize?: number;
  client?: SupabaseClient<Database>;
}

export interface ExecuteStatementImportResult {
  importRecord: StatementImportRow;
  importedCount: number;
  skippedCount: number;
}

/**
 * Uploads the original statement file to the user's private Storage folder (`{userId}/...`),
 * records the import run in `public.statement_imports`, and inserts validated transactions
 * linked via `import_id`.
 *
 * Reliability guarantees:
 * - Up to 1,000 rows insert in a single atomic PostgREST/PostgreSQL transaction.
 * - For multi-batch imports (>1,000 rows), if any later batch fails, a compensating rollback
 *   deletes all transactions tagged with `importId` and verifies zero remain before allowing retry.
 * - If rollback cannot be verified, `StatementImportError` sets `blockBlindRetry: true` so the UI
 *   blocks blind retries and preserves exact `imported_count` / `skipped_count` values.
 * - Failure of the final `status = 'completed'` update is isolated from transaction insertion so
 *   committed transactions are never misreported as failed.
 */
export async function executeStatementImport(
  params: ExecuteStatementImportParams,
): Promise<ExecuteStatementImportResult> {
  const { userId, file, rowsToImport, totalRowCount, skippedCount } = params;
  const client = params.client ?? getSupabaseClient();
  const uid = userId.trim();

  if (!uid) {
    throw new StatementImportError(
      "validation_error",
      "You must be signed in to import a bank statement.",
    );
  }

  const fileError = validateStatementFile(file);
  if (fileError) {
    throw new StatementImportError("validation_error", fileError);
  }

  if (rowsToImport.length === 0) {
    throw new StatementImportError(
      "validation_error",
      "Select at least one valid transaction to import.",
    );
  }

  // Validate every transaction against DB constraints before uploading or writing anything.
  const validatedPayloads = rowsToImport.map((row, idx) => {
    const check = validateTransaction(row);
    if (!check.ok) {
      const firstError = Object.values(check.errors)[0];
      throw new StatementImportError(
        "validation_error",
        `Row ${idx + 1}: ${firstError ?? "Invalid transaction data."}`,
      );
    }
    return check.data;
  });

  const safeTotalRows = Math.max(0, totalRowCount);
  const safeSkippedCount = Math.max(0, skippedCount);
  const effectiveChunkSize = Math.max(
    1,
    Math.min(INSERT_CHUNK_SIZE, Math.floor(params.chunkSize ?? INSERT_CHUNK_SIZE)),
  );

  const isPdf = detectStatementFormat(file.name) === "pdf";
  const importId = crypto.randomUUID();
  const storagePath = buildStatementStoragePath(uid, importId, file.name);
  const contentType = resolveStatementContentType(file);

  // 1. Upload original statement to private Storage bucket under `{userId}/...`.
  const { error: uploadError } = await client.storage
    .from(STATEMENTS_BUCKET)
    .upload(storagePath, file, {
      contentType,
      upsert: false,
    });

  if (uploadError) {
    throw new StatementImportError("storage_upload_failed", formatImportError(uploadError, isPdf), {
      blockBlindRetry: false,
      committedCount: 0,
      importId: null,
    });
  }

  // 2. Record statement import metadata row (`skipped_count` reflects only intentionally skipped rows).
  const { data: createdImport, error: createImportError } = await client
    .from("statement_imports")
    .insert({
      id: importId,
      user_id: uid,
      file_name: file.name.trim().slice(0, 255),
      storage_path: storagePath,
      file_size_bytes: file.size,
      mime_type: contentType,
      row_count: safeTotalRows,
      imported_count: 0,
      skipped_count: safeSkippedCount,
      status: "uploaded",
    })
    .select("*")
    .single();

  if (createImportError || !createdImport) {
    // Clean up orphaned storage file if metadata insert fails.
    await client.storage.from(STATEMENTS_BUCKET).remove([storagePath]);
    throw new StatementImportError(
      "metadata_insert_failed",
      formatImportError(createImportError, isPdf),
      {
        blockBlindRetry: false,
        committedCount: 0,
        importId: null,
      },
    );
  }

  // 3. Batch-insert validated transactions linked to this import run.
  let insertedTotal = 0;
  try {
    for (let offset = 0; offset < validatedPayloads.length; offset += effectiveChunkSize) {
      const chunk = validatedPayloads.slice(offset, offset + effectiveChunkSize);
      const dbRows = chunk.map((item) => ({
        user_id: uid,
        description: item.description.trim(),
        amount: Math.round(item.amount * 100) / 100,
        currency: item.currency,
        type: item.type,
        category: item.category.trim(),
        date: item.date,
        payment_method: item.paymentMethod.trim(),
        status: item.status,
        notes: item.notes.trim(),
        import_id: importId,
      }));

      const { error: insertError } = await client.from("transactions").insert(dbRows);
      if (insertError) {
        throw insertError;
      }
      insertedTotal += chunk.length;
    }
  } catch (insertFailure) {
    const baseMessage = formatImportError(insertFailure, isPdf);

    // Case A: First batch failed — zero transactions were committed.
    if (insertedTotal === 0) {
      await client
        .from("statement_imports")
        .update({
          status: "failed",
          imported_count: 0,
          skipped_count: safeSkippedCount,
        })
        .eq("id", importId)
        .eq("user_id", uid);

      throw new StatementImportError("rolled_back", baseMessage, {
        blockBlindRetry: false,
        committedCount: 0,
        importId,
      });
    }

    // Case B: A later batch failed after earlier batches committed — run & verify compensating rollback.
    let rollbackVerified = false;
    let remainingCount = insertedTotal;

    const { error: rollbackDeleteError } = await client
      .from("transactions")
      .delete()
      .eq("import_id", importId)
      .eq("user_id", uid);

    if (!rollbackDeleteError) {
      const { data: remainingRows, error: verifyError } = await client
        .from("transactions")
        .select("id")
        .eq("import_id", importId)
        .eq("user_id", uid);

      if (!verifyError && Array.isArray(remainingRows)) {
        remainingCount = remainingRows.length;
        rollbackVerified = remainingCount === 0;
      }
    }

    if (rollbackVerified) {
      await client
        .from("statement_imports")
        .update({
          status: "failed",
          imported_count: 0,
          skipped_count: safeSkippedCount,
        })
        .eq("id", importId)
        .eq("user_id", uid);

      throw new StatementImportError(
        "rolled_back",
        `${baseMessage} Earlier rows from this import were safely rolled back so no partial or duplicate transactions remain. You can safely retry.`,
        {
          blockBlindRetry: false,
          committedCount: 0,
          importId,
        },
      );
    }

    // Rollback failed or could not be verified — record accurate committed count and block blind retries.
    await client
      .from("statement_imports")
      .update({
        status: "failed",
        imported_count: remainingCount,
        skipped_count: safeSkippedCount,
      })
      .eq("id", importId)
      .eq("user_id", uid);

    throw new StatementImportError(
      "partial_rollback_failed",
      `Import interrupted after saving ${remainingCount} of ${validatedPayloads.length} transactions, and automatic rollback could not be completed. Partial-import recovery is required—do not retry blindly. Open Transactions to review the saved entries or re-upload after refreshing so duplicates are skipped.`,
      {
        blockBlindRetry: true,
        committedCount: remainingCount,
        importId,
      },
    );
  }

  // 4. Mark import run completed (isolated from Step 3 so committed rows are never marked failed).
  const { data: completedImport, error: updateError } = await client
    .from("statement_imports")
    .update({
      status: "completed",
      imported_count: insertedTotal,
      skipped_count: safeSkippedCount,
    })
    .eq("id", importId)
    .eq("user_id", uid)
    .select("*")
    .single();

  if (updateError || !completedImport) {
    const statusReason = formatImportError(updateError, isPdf);
    throw new StatementImportError(
      "status_update_failed",
      `All ${insertedTotal} transactions were saved to your account, but FinTrack could not update the upload history status to completed (${statusReason}). Do not re-import this statement—check your Transactions page to confirm your saved entries.`,
      {
        blockBlindRetry: true,
        committedCount: insertedTotal,
        importId,
      },
    );
  }

  return {
    importRecord: completedImport,
    importedCount: insertedTotal,
    skippedCount: safeSkippedCount,
  };
}
