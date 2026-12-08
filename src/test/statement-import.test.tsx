import type { SupabaseClient } from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ImportReviewTable } from "@/components/fintrack/import-review-table";
import type { Database, StatementImportRow } from "@/lib/database.types";
import type { Transaction, TransactionInput } from "@/lib/finance";
import {
  executeStatementImport,
  fetchUserStatementImports,
  formatImportError,
  INSERT_CHUNK_SIZE,
  resolveStatementContentType,
  StatementImportError,
} from "@/lib/imports";
import { buildStatementStoragePath } from "@/lib/supabase";
import {
  applyValidationAndDuplicates,
  autoDetectColumnMapping,
  buildReviewRows,
  detectExplicitCurrency,
  parsePdfPositionedItems,
  parseRawMatrix,
  parseStatementAmount,
  parseStatementDate,
  reviewRowToTransactionInput,
  validateStatementBytes,
  validateStatementFile,
  type PdfPositionedItem,
  type ReviewableImportRow,
} from "@/lib/statement-parser";

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-existing-1",
    description: "Swiggy Instamart",
    amount: 845.5,
    currency: "INR",
    type: "expense",
    category: "Food",
    date: "2026-11-18",
    paymentMethod: "UPI",
    status: "Completed",
    notes: "Ref: UTR9988776655",
    unsaved: false,
    ...overrides,
  };
}

function makeImportRow(overrides: Partial<StatementImportRow> = {}): StatementImportRow {
  return {
    id: "import-1",
    user_id: "user-123",
    file_name: "november-statement.pdf",
    storage_path: "user-123/import-1_november-statement.pdf",
    file_size_bytes: 2048,
    mime_type: "application/pdf",
    row_count: 2,
    imported_count: 2,
    skipped_count: 0,
    status: "completed",
    created_at: "2026-12-01T08:00:00Z",
    ...overrides,
  };
}

function makeValidInput(overrides: Partial<TransactionInput> = {}): TransactionInput {
  return {
    description: "Monthly Salary",
    amount: 75000,
    currency: "INR",
    type: "income",
    category: "Salary",
    date: "2026-11-30",
    paymentMethod: "Bank Transfer",
    status: "Completed",
    notes: "Ref: NEFT12345678",
    ...overrides,
  };
}

describe("PDF bank statement extraction (parsePdfPositionedItems)", () => {
  it("extracts multi-column bank statement rows, wrapped descriptions, references, balances, and explicit currency", () => {
    const page1: PdfPositionedItem[] = [
      // Statement header metadata
      { str: "Acme Bank Statement (INR)", x: 40, y: 780, width: 180 },
      { str: "Account Number: XXXX4321", x: 40, y: 760, width: 150 },
      // Column headers
      { str: "Txn Date", x: 40, y: 720, width: 55 },
      { str: "Description", x: 110, y: 720, width: 120 },
      { str: "Ref No", x: 260, y: 720, width: 60 },
      { str: "Debit", x: 340, y: 720, width: 55 },
      { str: "Credit", x: 415, y: 720, width: 55 },
      { str: "Balance", x: 490, y: 720, width: 65 },
      // Row 1 (Expense with wrapped second line)
      { str: "18/11/2026", x: 40, y: 695, width: 55 },
      { str: "Swiggy Instamart", x: 110, y: 695, width: 110 },
      { str: "UTR9988776655", x: 260, y: 695, width: 70 },
      { str: "845.50", x: 342, y: 695, width: 45 },
      { str: "48,154.50", x: 492, y: 695, width: 55 },
      { str: "Bengaluru Order", x: 112, y: 682, width: 95 },
      // Row 2 (Income)
      { str: "25/11/2026", x: 40, y: 660, width: 55 },
      { str: "Acme Corp Payroll", x: 110, y: 660, width: 110 },
      { str: "NEFT5544332211", x: 260, y: 660, width: 75 },
      { str: "75,000.00", x: 418, y: 660, width: 55 },
      { str: "1,23,154.50", x: 492, y: 660, width: 60 },
      // Footer noise
      { str: "Page 1 of 2", x: 250, y: 40, width: 60 },
    ];

    const page2: PdfPositionedItem[] = [
      // Repeated table header on page 2 should be skipped
      { str: "Txn Date", x: 40, y: 720, width: 55 },
      { str: "Description", x: 110, y: 720, width: 120 },
      { str: "Ref No", x: 260, y: 720, width: 60 },
      { str: "Debit", x: 340, y: 720, width: 55 },
      { str: "Credit", x: 415, y: 720, width: 55 },
      { str: "Balance", x: 490, y: 720, width: 65 },
      // Row 3 on page 2
      { str: "28/11/2026", x: 40, y: 695, width: 55 },
      { str: "BESCOM Electricity Bill", x: 110, y: 695, width: 120 },
      { str: "UPI7766554433", x: 260, y: 695, width: 70 },
      { str: "2,100.00", x: 342, y: 695, width: 48 },
      { str: "1,21,054.50", x: 492, y: 695, width: 60 },
      { str: "Closing Balance 1,21,054.50", x: 40, y: 640, width: 160 },
    ];

    const parsed = parsePdfPositionedItems([page1, page2]);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.format).toBe("pdf");
    expect(parsed.pageCount).toBe(2);
    expect(parsed.detectedCurrency).toBe("INR");
    expect(parsed.headers).toEqual([
      "Txn Date",
      "Description",
      "Ref No",
      "Debit",
      "Credit",
      "Balance",
    ]);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toEqual([
      "18/11/2026",
      "Swiggy Instamart Bengaluru Order",
      "UTR9988776655",
      "845.50",
      "",
      "48,154.50",
    ]);
    expect(parsed.rows[1]).toEqual([
      "25/11/2026",
      "Acme Corp Payroll",
      "NEFT5544332211",
      "",
      "75,000.00",
      "1,23,154.50",
    ]);
    expect(parsed.rows[2]?.[0]).toBe("28/11/2026");
  });

  it("uses pattern-guided extraction with a warning when headers are absent and never guesses unsigned types", () => {
    const page: PdfPositionedItem[] = [
      { str: "2026-11-05 Coffee Roasters UTR12345678 12.50 DR 500.00", x: 40, y: 700, width: 400 },
      { str: "2026-11-06 Freelance Payout 1500.00 2000.00", x: 40, y: 680, width: 400 },
    ];

    const parsed = parsePdfPositionedItems([page]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.warnings.length).toBeGreaterThan(0);
    expect(parsed.rows).toHaveLength(2);

    const mapping = autoDetectColumnMapping(parsed.headers);
    const review = buildReviewRows({
      rawRows: parsed.rows,
      mapping,
      statementCurrency: "USD",
      dateFormat: "auto",
      defaultPaymentMethod: "Bank Transfer",
      existingTransactions: [],
    });

    // Row 1 had explicit "DR" -> expense
    expect(review[0]?.type).toBe("expense");
    expect(review[0]?.amount).toBe(12.5);
    expect(review[0]?.reference).toBe("UTR12345678");
    expect(review[0]?.errors).toEqual([]);

    // Row 2 had an unsigned amount with no type -> NOT guessed, flagged for manual review
    expect(review[1]?.type).toBe("");
    expect(review[1]?.selected).toBe(false);
    expect(review[1]?.errors).toContain("Select Income or Expense.");
  });

  it("detects scanned/image-based PDFs with no selectable text and returns a clear explanation", () => {
    const scannedPages: PdfPositionedItem[][] = [[], [{ str: "   ", x: 0, y: 0, width: 0 }]];
    const result = parsePdfPositionedItems(scannedPages);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("scanned_pdf");
    expect(result.message.toLowerCase()).toContain("ocr");
    expect(result.message.toLowerCase()).toContain("scanned");
  });

  it("returns no_transactions_found when a text PDF contains prose with no statement rows", () => {
    const prosePage: PdfPositionedItem[] = [
      { str: "Welcome to FinTrack Banking Terms and Conditions", x: 40, y: 740, width: 320 },
      {
        str: "Please keep your account credentials confidential at all times.",
        x: 40,
        y: 720,
        width: 340,
      },
    ];
    const result = parsePdfPositionedItems([prosePage]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("no_transactions_found");
  });
});

describe("File and byte validation", () => {
  it("accepts PDF (primary) and CSV/XLSX/XLS (optional) within 10 MB", () => {
    expect(
      validateStatementFile({ name: "statement.pdf", size: 50_000, type: "application/pdf" }),
    ).toBeNull();
    expect(
      validateStatementFile({ name: "statement.csv", size: 4_000, type: "text/csv" }),
    ).toBeNull();
    expect(validateStatementFile({ name: "statement.xlsx", size: 8_000 })).toBeNull();
    expect(validateStatementFile({ name: "statement.xls", size: 8_000 })).toBeNull();
  });

  it("rejects unsupported extensions, empty files, oversized files, and mismatched MIME types", () => {
    expect(validateStatementFile({ name: "malware.exe", size: 100 })).toMatch(/Unsupported/i);
    expect(validateStatementFile({ name: "scan.png", size: 100 })).toMatch(/Unsupported/i);
    expect(validateStatementFile({ name: "empty.pdf", size: 0 })).toMatch(/empty/i);
    expect(validateStatementFile({ name: "huge.pdf", size: 11 * 1024 * 1024 })).toMatch(/10 MB/i);
    expect(validateStatementFile({ name: "fake.pdf", size: 500, type: "image/png" })).toMatch(
      /does not match a PDF/i,
    );
  });

  it("validates PDF and XLSX magic bytes", () => {
    const validPdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n");
    const fakePdf = new TextEncoder().encode("<html>not a pdf</html>");
    const validZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const fakeZip = new Uint8Array([0x00, 0x01, 0x02, 0x03]);

    expect(validateStatementBytes("pdf", validPdf)).toBeNull();
    expect(validateStatementBytes("pdf", fakePdf)).toMatch(/%PDF/i);
    expect(validateStatementBytes("xlsx", validZip)).toBeNull();
    expect(validateStatementBytes("xlsx", fakeZip)).toMatch(/XLSX/i);
  });
});

describe("Zero-guessing date, amount, currency, and CSV matrix validation", () => {
  it("flags ambiguous numeric dates in auto mode and resolves them only when user picks DMY/MDY", () => {
    const autoAmbiguous = parseStatementDate("04/05/2026", "auto");
    expect(autoAmbiguous.ok).toBe(false);
    if (!autoAmbiguous.ok) {
      expect(autoAmbiguous.ambiguous).toBe(true);
    }

    const asDmy = parseStatementDate("04/05/2026", "DMY");
    expect(asDmy).toEqual({ ok: true, iso: "2026-05-04" });

    const asMdy = parseStatementDate("04/05/2026", "MDY");
    expect(asMdy).toEqual({ ok: true, iso: "2026-04-05" });

    // Unambiguous dates parse directly in auto mode
    expect(parseStatementDate("25/11/2026", "auto")).toEqual({ ok: true, iso: "2026-11-25" });
    expect(parseStatementDate("2026-11-25", "auto")).toEqual({ ok: true, iso: "2026-11-25" });
    expect(parseStatementDate("12 Nov 2026", "auto")).toEqual({ ok: true, iso: "2026-11-12" });
    expect(parseStatementDate("Nov 12, 2026", "auto")).toEqual({ ok: true, iso: "2026-11-12" });
  });

  it("parses formatted amounts with explicit signs/DR/CR without inventing types for bare numbers", () => {
    expect(parseStatementAmount("1,250.50 DR")).toEqual({
      amount: 1250.5,
      inferredType: "expense",
    });
    expect(parseStatementAmount("₹ 5,000.00 CR")).toEqual({ amount: 5000, inferredType: "income" });
    expect(parseStatementAmount("(420.00)")).toEqual({ amount: 420, inferredType: "expense" });
    expect(parseStatementAmount("-89.99")).toEqual({ amount: 89.99, inferredType: "expense" });
    expect(parseStatementAmount("+250.00")).toEqual({ amount: 250, inferredType: "income" });
    expect(parseStatementAmount("1,200.00")).toEqual({ amount: 1200, inferredType: null });
    expect(parseStatementAmount("-")).toBeNull();
  });

  it("detects explicit currency codes/symbols and refuses to guess bare $", () => {
    expect(detectExplicitCurrency("Statement Currency: INR")).toBe("INR");
    expect(detectExplicitCurrency("Balance ₹12,400.00")).toBe("INR");
    expect(detectExplicitCurrency("Amount (€)")).toBe("EUR");
    expect(detectExplicitCurrency("Balance $1,200.00")).toBeNull(); // Bare $ is ambiguous across USD/CAD/AUD/SGD
    expect(detectExplicitCurrency("INR and USD mixed")).toBeNull();
  });

  it("skips bank metadata preamble rows in CSV matrices and strips formula prefixes", () => {
    const matrix = [
      ["MyBank Statement Export"],
      ["Currency: EUR"],
      ["Date", "Description", "Debit", "Credit"],
      ["2026-11-10", "=CMD|' /C calc'!A0 Coffee", "4.50", ""],
      ["2026-11-11", "Client Refund", "", "120.00"],
    ];

    const parsed = parseRawMatrix(matrix, "csv");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.detectedCurrency).toBe("EUR");
    expect(parsed.headers).toEqual(["Date", "Description", "Debit", "Credit"]);
    expect(parsed.rows).toHaveLength(2);

    const mapping = autoDetectColumnMapping(parsed.headers);
    const review = buildReviewRows({
      rawRows: parsed.rows,
      mapping,
      statementCurrency: parsed.detectedCurrency ?? "",
      dateFormat: "auto",
      defaultPaymentMethod: "Card",
      existingTransactions: [],
    });

    expect(review[0]?.description.startsWith("=")).toBe(false);
    expect(review[0]?.type).toBe("expense");
    expect(review[1]?.type).toBe("income");
  });

  it("flags rows missing currency or containing both debit and credit values", () => {
    const mapping = autoDetectColumnMapping(["Date", "Description", "Debit", "Credit"]);
    const review = buildReviewRows({
      rawRows: [
        ["2026-11-10", "Broken Row", "100.00", "200.00"],
        ["2026-11-11", "Missing Currency Row", "50.00", ""],
      ],
      mapping,
      statementCurrency: "",
      dateFormat: "auto",
      defaultPaymentMethod: "Bank Transfer",
      existingTransactions: [],
    });

    expect(review[0]?.selected).toBe(false);
    expect(review[0]?.errors.some((e) => e.includes("both debit and credit"))).toBe(true);
    expect(review[1]?.selected).toBe(false);
    expect(review[1]?.errors).toContain("Select the transaction currency.");
  });
});

describe("Duplicate detection (existing account & within-file)", () => {
  it("flags duplicates against existing transactions (by fingerprint and by reference) and within the same statement", () => {
    const existing = [makeTx()];
    const mapping = autoDetectColumnMapping([
      "Date",
      "Description",
      "Reference",
      "Debit",
      "Credit",
    ]);

    const review = buildReviewRows({
      rawRows: [
        // Exact match with existing transaction
        ["2026-11-18", "Swiggy Instamart", "UTR9988776655", "845.50", ""],
        // Different description wording, same date/amount/currency + same reference -> existing duplicate
        ["2026-11-18", "SWIGGY ONLINE ORDER", "UTR9988776655", "845.50", ""],
        // Fresh unique transaction
        ["2026-11-20", "Metro Rail Pass", "UPI11223344", "450.00", ""],
        // Duplicate of row 3 within the same file
        ["2026-11-20", "Metro Rail Pass", "UPI11223344", "450.00", ""],
      ],
      mapping,
      statementCurrency: "INR",
      dateFormat: "auto",
      defaultPaymentMethod: "UPI",
      existingTransactions: existing,
    });

    expect(review[0]?.duplicateKind).toBe("existing");
    expect(review[0]?.selected).toBe(false);

    expect(review[1]?.duplicateKind).toBe("existing");
    expect(review[1]?.selected).toBe(false);

    expect(review[2]?.duplicateKind).toBe("none");
    expect(review[2]?.selected).toBe(true);

    expect(review[3]?.duplicateKind).toBe("within_file");
    expect(review[3]?.selected).toBe(false);

    // Converting ready row produces a valid TransactionInput
    const payload = reviewRowToTransactionInput(review[2]!);
    expect(payload).not.toBeNull();
    expect(payload?.amount).toBe(450);
    expect(payload?.notes).toContain("Ref: UPI11223344");
  });

  it("re-evaluates validation and selection when a row is edited inline", () => {
    const row: ReviewableImportRow = {
      rowId: "row-1",
      sourceRowNumber: 1,
      date: "",
      rawDate: "04/05/2026",
      description: "Coffee Shop",
      amount: 250,
      rawAmount: "250",
      type: "expense",
      currency: "INR",
      category: "Food",
      paymentMethod: "UPI",
      status: "Completed",
      balance: "",
      reference: "",
      notes: "",
      selected: false,
      duplicateKind: "none",
      errors: ["Confirm a valid YYYY-MM-DD date."],
    };

    const fixed = applyValidationAndDuplicates([{ ...row, date: "2026-05-04" }], [], false);
    expect(fixed[0]?.errors).toEqual([]);
    expect(fixed[0]?.selected).toBe(true);
  });
});

describe("Supabase statement import service & failure handling", () => {
  it("uploads to private user storage path, records statement_imports, inserts linked transactions, and marks completed without public URLs", async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const remove = vi.fn().mockResolvedValue({ data: null, error: null });
    const getPublicUrl = vi.fn();

    const insertImportSingle = vi.fn().mockResolvedValue({
      data: makeImportRow({ status: "uploaded", imported_count: 0 }),
      error: null,
    });
    const updateImportSingle = vi.fn().mockResolvedValue({
      data: makeImportRow({ status: "completed", imported_count: 1 }),
      error: null,
    });
    const txInsert = vi.fn().mockResolvedValue({ error: null });

    const from = vi.fn((table: string) => {
      if (table === "statement_imports") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({ single: insertImportSingle }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({ single: updateImportSingle }),
              }),
            }),
          }),
        };
      }
      if (table === "transactions") {
        return { insert: txInsert };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload, remove, getPublicUrl }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File(["%PDF-1.7 sample"], "november.pdf", { type: "application/pdf" });
    const result = await executeStatementImport({
      userId: "user-123",
      file: pdfFile,
      rowsToImport: [makeValidInput()],
      totalRowCount: 2,
      skippedCount: 1,
      client: mockClient,
    });

    expect(upload).toHaveBeenCalledTimes(1);
    const uploadedPath = upload.mock.calls[0]?.[0] as string;
    expect(uploadedPath.startsWith("user-123/")).toBe(true);
    expect(uploadedPath.endsWith("_november.pdf")).toBe(true);
    expect(upload.mock.calls[0]?.[2]).toMatchObject({
      contentType: "application/pdf",
      upsert: false,
    });
    expect(getPublicUrl).not.toHaveBeenCalled();

    expect(txInsert).toHaveBeenCalledTimes(1);
    const insertedRows = txInsert.mock.calls[0]?.[0] as { user_id: string; import_id: string }[];
    expect(insertedRows[0]?.user_id).toBe("user-123");
    expect(insertedRows[0]?.import_id).toBeTruthy();

    expect(result.importedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(result.importRecord.status).toBe("completed");
  });

  it("explains the Storage bucket PDF policy update if Supabase Storage rejects a PDF upload", async () => {
    const upload = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "mime type application/pdf is not supported" },
    });
    const from = vi.fn();

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File(["%PDF-1.7 sample"], "statement.pdf", { type: "application/pdf" });

    await expect(
      executeStatementImport({
        userId: "user-123",
        file: pdfFile,
        rowsToImport: [makeValidInput()],
        totalRowCount: 1,
        skippedCount: 0,
        client: mockClient,
      }),
    ).rejects.toThrow(/application\/pdf/);

    expect(from).not.toHaveBeenCalled();
  });

  it("cleans up the uploaded file from Storage if inserting statement_imports metadata fails", async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const remove = vi.fn().mockResolvedValue({ data: null, error: null });

    const from = vi.fn().mockReturnValue({
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: null,
            error: { message: "new row violates row-level security policy" },
          }),
        }),
      }),
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload, remove }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const csvFile = new File(["Date,Description,Debit\n2026-11-01,Tea,50"], "statement.csv", {
      type: "text/csv",
    });

    await expect(
      executeStatementImport({
        userId: "user-123",
        file: csvFile,
        rowsToImport: [makeValidInput()],
        totalRowCount: 1,
        skippedCount: 0,
        client: mockClient,
      }),
    ).rejects.toThrow(/permission/i);

    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("marks statement_imports status as failed when transaction batch insert fails", async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const markFailedUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    });

    const from = vi.fn((table: string) => {
      if (table === "statement_imports") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: makeImportRow({ status: "uploaded" }),
                error: null,
              }),
            }),
          }),
          update: markFailedUpdate,
        };
      }
      if (table === "transactions") {
        return {
          insert: vi.fn().mockResolvedValue({
            error: { message: "network timeout while saving transactions" },
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const csvFile = new File(["Date,Description,Debit\n2026-11-01,Tea,50"], "statement.csv", {
      type: "text/csv",
    });

    await expect(
      executeStatementImport({
        userId: "user-123",
        file: csvFile,
        rowsToImport: [makeValidInput()],
        totalRowCount: 1,
        skippedCount: 0,
        client: mockClient,
      }),
    ).rejects.toThrow(/connection|reach Supabase/i);

    expect(markFailedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", imported_count: 0 }),
    );
  });

  it("rejects empty selections or invalid transactions before touching Supabase Storage", async () => {
    const upload = vi.fn();
    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from: vi.fn(),
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File(["%PDF-1.7 sample"], "statement.pdf", { type: "application/pdf" });

    await expect(
      executeStatementImport({
        userId: "user-123",
        file: pdfFile,
        rowsToImport: [],
        totalRowCount: 0,
        skippedCount: 0,
        client: mockClient,
      }),
    ).rejects.toThrow(/at least one valid transaction/i);

    await expect(
      executeStatementImport({
        userId: "user-123",
        file: pdfFile,
        rowsToImport: [makeValidInput({ amount: -10 })],
        totalRowCount: 1,
        skippedCount: 0,
        client: mockClient,
      }),
    ).rejects.toThrow(/Row 1/i);

    expect(upload).not.toHaveBeenCalled();
  });

  it("fetches statement upload history scoped strictly to the signed-in user", async () => {
    const order = vi.fn().mockResolvedValue({ data: [makeImportRow()], error: null });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const history = await fetchUserStatementImports("user-123", mockClient);
    expect(from).toHaveBeenCalledWith("statement_imports");
    expect(eq).toHaveBeenCalledWith("user_id", "user-123");
    expect(history).toHaveLength(1);

    await expect(fetchUserStatementImports("   ", mockClient)).rejects.toThrow(/signed in/i);
    expect(formatImportError(new Error("JWT expired"))).toMatch(/session has expired/i);
  });
});

describe("ImportReviewTable UI", () => {
  it("renders Ready, Needs review, and Duplicate rows, disables invalid checkboxes, and supports inline editing", () => {
    const rows: ReviewableImportRow[] = [
      {
        rowId: "row-1",
        sourceRowNumber: 1,
        date: "2026-11-18",
        rawDate: "18/11/2026",
        description: "Groceries",
        amount: 450,
        rawAmount: "450",
        type: "expense",
        currency: "INR",
        category: "Food",
        paymentMethod: "UPI",
        status: "Completed",
        balance: "12,000.00",
        reference: "UPI123456",
        notes: "Ref: UPI123456",
        selected: true,
        duplicateKind: "none",
        errors: [],
      },
      {
        rowId: "row-2",
        sourceRowNumber: 2,
        date: "",
        rawDate: "04/05/2026",
        description: "Ambiguous Row",
        amount: 200,
        rawAmount: "200",
        type: "",
        currency: "INR",
        category: "",
        paymentMethod: "Bank Transfer",
        status: "Completed",
        balance: "",
        reference: "",
        notes: "",
        selected: false,
        duplicateKind: "none",
        errors: ["Select Income or Expense."],
      },
      {
        rowId: "row-3",
        sourceRowNumber: 3,
        date: "2026-11-18",
        rawDate: "18/11/2026",
        description: "Swiggy Instamart",
        amount: 845.5,
        rawAmount: "845.50",
        type: "expense",
        currency: "INR",
        category: "Food",
        paymentMethod: "UPI",
        status: "Completed",
        balance: "",
        reference: "UTR9988776655",
        notes: "Ref: UTR9988776655",
        selected: false,
        duplicateKind: "existing",
        errors: [],
      },
    ];

    const onUpdateRow = vi.fn();
    const onToggleRow = vi.fn();

    render(
      <ImportReviewTable
        rows={rows}
        onUpdateRow={onUpdateRow}
        onToggleRow={onToggleRow}
        onSelectAllReady={vi.fn()}
        onDeselectAll={vi.fn()}
      />,
    );

    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Select Income or Expense.")).toBeInTheDocument();
    expect(screen.getByText("Duplicate in account")).toBeInTheDocument();

    const invalidCheckbox = screen.getByLabelText("Select row 2");
    expect(invalidCheckbox).toBeDisabled();

    const descInput = screen.getByLabelText("Row 1 description");
    fireEvent.change(descInput, { target: { value: "Organic Groceries" } });
    expect(onUpdateRow).toHaveBeenCalledWith("row-1", { description: "Organic Groceries" });

    // Filter tab works
    fireEvent.click(screen.getByRole("tab", { name: /Duplicates/i }));
    expect(screen.getByText("Duplicate in account")).toBeInTheDocument();
    expect(screen.queryByText("Select Income or Expense.")).not.toBeInTheDocument();
  });
});

describe("Phase 5 audit hardening — partial imports, rollback, counts & MIME", () => {
  it("uses 1000-row single-batch inserts by default for atomic PostgreSQL execution", () => {
    expect(INSERT_CHUNK_SIZE).toBe(1000);
  });

  it("rolls back batch 1 and verifies zero rows remain when batch 2 fails, keeping skipped_count accurate", async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const txInsert = vi
      .fn()
      .mockResolvedValueOnce({ error: null }) // Batch 1 (2 rows) commits
      .mockResolvedValueOnce({ error: { message: "network reset on batch 2" } }); // Batch 2 fails

    const rollbackDeleteEqUser = vi.fn().mockResolvedValue({ error: null });
    const rollbackDeleteEqImport = vi.fn().mockReturnValue({ eq: rollbackDeleteEqUser });
    const rollbackDelete = vi.fn().mockReturnValue({ eq: rollbackDeleteEqImport });

    const verifySelectEqUser = vi.fn().mockResolvedValue({ data: [], error: null });
    const verifySelectEqImport = vi.fn().mockReturnValue({ eq: verifySelectEqUser });
    const verifySelect = vi.fn().mockReturnValue({ eq: verifySelectEqImport });

    const importUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    });

    const from = vi.fn((table: string) => {
      if (table === "statement_imports") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: makeImportRow({ status: "uploaded", row_count: 8, skipped_count: 5 }),
                error: null,
              }),
            }),
          }),
          update: importUpdate,
        };
      }
      if (table === "transactions") {
        return {
          insert: txInsert,
          delete: rollbackDelete,
          select: verifySelect,
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File(["%PDF-1.7 sample"], "statement.pdf", { type: "application/pdf" });
    const rows = [
      makeValidInput({ description: "Row One" }),
      makeValidInput({ description: "Row Two" }),
      makeValidInput({ description: "Row Three" }),
    ];

    let caught: unknown;
    try {
      await executeStatementImport({
        userId: "user-123",
        file: pdfFile,
        rowsToImport: rows,
        totalRowCount: 8,
        skippedCount: 5, // 5 intentionally skipped duplicates
        chunkSize: 2,
        client: mockClient,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(StatementImportError);
    const err = caught as StatementImportError;
    expect(err.code).toBe("rolled_back");
    expect(err.blockBlindRetry).toBe(false);
    expect(err.committedCount).toBe(0);
    expect(err.message).toMatch(/rolled back/i);

    expect(txInsert).toHaveBeenCalledTimes(2);
    expect(rollbackDelete).toHaveBeenCalledTimes(1);
    expect(verifySelect).toHaveBeenCalledWith("id");
    expect(importUpdate).toHaveBeenCalledWith({
      status: "failed",
      imported_count: 0,
      skipped_count: 5, // Never inflated with failed rows!
    });
  });

  it("blocks blind retries and records accurate committed counts when compensating rollback fails", async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const txInsert = vi
      .fn()
      .mockResolvedValueOnce({ error: null }) // Batch 1 (2 rows) commits
      .mockResolvedValueOnce({ error: { message: "connection lost" } }); // Batch 2 fails

    const rollbackDelete = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: { message: "network offline during delete" } }),
      }),
    });

    const importUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    });

    const from = vi.fn((table: string) => {
      if (table === "statement_imports") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: makeImportRow({ status: "uploaded" }),
                error: null,
              }),
            }),
          }),
          update: importUpdate,
        };
      }
      if (table === "transactions") {
        return {
          insert: txInsert,
          delete: rollbackDelete,
          select: vi.fn(),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File(["%PDF-1.7 sample"], "statement.pdf", { type: "application/pdf" });
    const rows = [
      makeValidInput({ description: "Row One" }),
      makeValidInput({ description: "Row Two" }),
      makeValidInput({ description: "Row Three" }),
    ];

    let caught: unknown;
    try {
      await executeStatementImport({
        userId: "user-123",
        file: pdfFile,
        rowsToImport: rows,
        totalRowCount: 6,
        skippedCount: 3,
        chunkSize: 2,
        client: mockClient,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(StatementImportError);
    const err = caught as StatementImportError;
    expect(err.code).toBe("partial_rollback_failed");
    expect(err.blockBlindRetry).toBe(true);
    expect(err.committedCount).toBe(2);
    expect(err.message).toMatch(/partial-import recovery/i);
    expect(err.message).toMatch(/do not retry blindly/i);

    expect(importUpdate).toHaveBeenCalledWith({
      status: "failed",
      imported_count: 2,
      skipped_count: 3,
    });
  });

  it("handles final completed-status update failure without marking committed transactions as failed", async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const txInsert = vi.fn().mockResolvedValue({ error: null });

    const importUpdateCalls: Record<string, unknown>[] = [];
    const importUpdate = vi.fn((payload: Record<string, unknown>) => {
      importUpdateCalls.push(payload);
      return {
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "network timeout while finalizing status" },
              }),
            }),
          }),
        }),
      };
    });

    const from = vi.fn((table: string) => {
      if (table === "statement_imports") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: makeImportRow({ status: "uploaded" }),
                error: null,
              }),
            }),
          }),
          update: importUpdate,
        };
      }
      if (table === "transactions") {
        return { insert: txInsert };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File(["%PDF-1.7 sample"], "statement.pdf", { type: "application/pdf" });

    let caught: unknown;
    try {
      await executeStatementImport({
        userId: "user-123",
        file: pdfFile,
        rowsToImport: [
          makeValidInput({ description: "Salary" }),
          makeValidInput({ description: "Bonus" }),
        ],
        totalRowCount: 3,
        skippedCount: 1,
        client: mockClient,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(StatementImportError);
    const err = caught as StatementImportError;
    expect(err.code).toBe("status_update_failed");
    expect(err.blockBlindRetry).toBe(true);
    expect(err.committedCount).toBe(2);
    expect(err.message).toMatch(/All 2 transactions were saved/i);
    expect(err.message).toMatch(/status to completed/i);

    // Must ONLY attempt status='completed' — never overwrite with status='failed'
    expect(importUpdateCalls).toHaveLength(1);
    expect(importUpdateCalls[0]).toEqual({
      status: "completed",
      imported_count: 2,
      skipped_count: 1,
    });
  });

  it("normalizes application/octet-stream and empty MIME types to canonical Storage MIME types", async () => {
    expect(
      resolveStatementContentType({ name: "bank.pdf", type: "application/octet-stream" }),
    ).toBe("application/pdf");
    expect(resolveStatementContentType({ name: "bank.pdf", type: "" })).toBe("application/pdf");
    expect(
      resolveStatementContentType({ name: "export.csv", type: "application/octet-stream" }),
    ).toBe("text/csv");
    expect(resolveStatementContentType({ name: "export.csv", type: "text/plain" })).toBe(
      "text/plain",
    );
    expect(
      resolveStatementContentType({ name: "sheet.xlsx", type: "application/octet-stream" }),
    ).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(resolveStatementContentType({ name: "legacy.xls", type: "" })).toBe(
      "application/vnd.ms-excel",
    );

    // End-to-end check: uploading a .pdf with browser-reported application/octet-stream sends application/pdf
    const upload = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const from = vi.fn((table: string) => {
      if (table === "statement_imports") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: makeImportRow({ status: "uploaded" }),
                error: null,
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({
                    data: makeImportRow({ status: "completed", imported_count: 1 }),
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    const mockClient = {
      storage: { from: vi.fn().mockReturnValue({ upload }) },
      from,
    } as unknown as SupabaseClient<Database>;

    const octetPdf = new File(["%PDF-1.7"], "statement.pdf", {
      type: "application/octet-stream",
    });

    await executeStatementImport({
      userId: "user-123",
      file: octetPdf,
      rowsToImport: [makeValidInput()],
      totalRowCount: 1,
      skippedCount: 0,
      client: mockClient,
    });

    expect(upload.mock.calls[0]?.[2]).toMatchObject({ contentType: "application/pdf" });
  });

  it("retains validated extensions when buildStatementStoragePath truncates long filenames", () => {
    const longFile = `${"Very_Long_Bank_Statement_Export_Name_".repeat(6)}Oct2026.PDF`;
    const storagePath = buildStatementStoragePath("user-123", "imp-999", longFile);
    expect(storagePath.startsWith("user-123/imp-999_")).toBe(true);
    expect(storagePath.endsWith(".pdf")).toBe(true);
    expect(storagePath.split("imp-999_")[1]!.length).toBeLessThanOrEqual(120);
  });
});

describe("Phase 5 audit hardening — numbers, headerless PDFs, dates & currency", () => {
  it("parses valid international and Indian thousands separators and rejects comma-decimal amounts", () => {
    // International thousands grouping
    expect(parseStatementAmount("1,234.56")).toEqual({ amount: 1234.56, inferredType: null });
    expect(parseStatementAmount("1,234,567.89")).toEqual({
      amount: 1234567.89,
      inferredType: null,
    });

    // Indian thousands grouping
    expect(parseStatementAmount("1,23,456.78")).toEqual({ amount: 123456.78, inferredType: null });
    expect(parseStatementAmount("₹ 12,34,56,789.50 DR")).toEqual({
      amount: 123456789.5,
      inferredType: "expense",
    });

    // Comma-decimal amounts must NEVER be silently multiplied by 10x/100x
    expect(parseStatementAmount("45,99")).toBeNull();
    expect(parseStatementAmount("12,5")).toBeNull();
    expect(parseStatementAmount("1.250,50")).toBeNull();

    // Flagged clearly in review rows
    const mapping = autoDetectColumnMapping(["Date", "Description", "Debit", "Credit"]);
    const review = buildReviewRows({
      rawRows: [["2026-11-10", "European Bakery", "45,99", ""]],
      mapping,
      statementCurrency: "EUR",
      dateFormat: "auto",
      defaultPaymentMethod: "Card",
      existingTransactions: [],
    });
    expect(review[0]?.amount).toBeNull();
    expect(review[0]?.selected).toBe(false);
    expect(review[0]?.errors.some((e) => e.includes("45,99"))).toBe(true);
  });

  it("ignores unformatted integer reference numbers and preserves all 3 monetary columns in headerless PDFs", () => {
    const refFalsePositivePage: PdfPositionedItem[] = [
      {
        str: "2026-11-10 UPI Transfer 987654 500.00 12,000.00",
        x: 40,
        y: 700,
        width: 380,
      },
    ];

    const parsed1 = parsePdfPositionedItems([refFalsePositivePage]);
    expect(parsed1.ok).toBe(true);
    if (!parsed1.ok) return;
    expect(parsed1.headers).toEqual(["Date", "Description", "Reference", "Amount", "Balance"]);
    expect(parsed1.rows[0]?.[1]).toContain("987654");
    expect(parsed1.rows[0]?.[3]).toBe("500.00");
    expect(parsed1.rows[0]?.[4]).toBe("12,000.00");

    // 3 monetary columns (e.g. Debit, Credit, Balance) — middle column must NOT be discarded
    const threeColPage: PdfPositionedItem[] = [
      {
        str: "2026-11-10 Wire Transfer 0.00 1,500.00 25,000.00",
        x: 40,
        y: 700,
        width: 400,
      },
    ];

    const parsed2 = parsePdfPositionedItems([threeColPage]);
    expect(parsed2.ok).toBe(true);
    if (!parsed2.ok) return;
    expect(parsed2.headers).toEqual([
      "Date",
      "Description",
      "Reference",
      "Money Col 1",
      "Money Col 2",
      "Balance",
    ]);
    expect(parsed2.rows[0]?.[3]).toBe("0.00");
    expect(parsed2.rows[0]?.[4]).toBe("1,500.00");
    expect(parsed2.rows[0]?.[5]).toBe("25,000.00");
    expect(parsed2.warnings[0]).toMatch(/Step 3/i);
  });

  it("handles two-digit-year dates safely and directs ambiguous-date errors to Step 2 (Preview Data)", () => {
    // 26/05/04 could be 2004-05-26 (DMY) or 2026-05-04 (YMD) -> MUST be flagged ambiguous in auto mode
    const autoTwoDigit = parseStatementDate("26/05/04", "auto");
    expect(autoTwoDigit.ok).toBe(false);
    if (!autoTwoDigit.ok) {
      expect(autoTwoDigit.ambiguous).toBe(true);
      expect(autoTwoDigit.error).toContain("Step 2 (Preview Data)");
    }

    // Resolves cleanly when user selects explicit preference
    expect(parseStatementDate("26/05/04", "YMD")).toEqual({ ok: true, iso: "2026-05-04" });
    expect(parseStatementDate("26/05/04", "DMY")).toEqual({ ok: true, iso: "2004-05-26" });

    // 25/11/26 could be 2026-11-25 (DMY) or 2025-11-26 (YMD) -> ambiguous in auto mode
    expect(parseStatementDate("25/11/26", "auto").ok).toBe(false);

    // Unambiguous 2-digit year (99 cannot be day or month)
    expect(parseStatementDate("25/11/99", "auto")).toEqual({ ok: true, iso: "1999-11-25" });

    // 4-digit-year ambiguous date directs user to Step 2 (Preview Data)
    const fourDigitAmbig = parseStatementDate("04/05/2026", "auto");
    expect(fourDigitAmbig.ok).toBe(false);
    if (!fourDigitAmbig.ok) {
      expect(fourDigitAmbig.ambiguous).toBe(true);
      expect(fourDigitAmbig.error).toContain("Step 2 (Preview Data)");
    }

    // 4-digit year at end under explicit YMD preference is flagged rather than silently falling back
    expect(parseStatementDate("04/05/2026", "YMD").ok).toBe(false);
  });

  it("does not auto-detect Rs. as INR and requires ₹ or an explicit ISO currency code", () => {
    expect(detectExplicitCurrency("Balance Rs. 12,500.00")).toBeNull();
    expect(detectExplicitCurrency("Amount Rs 4,200")).toBeNull();
    expect(detectExplicitCurrency("Balance ₹12,500.00")).toBe("INR");
    expect(detectExplicitCurrency("Statement Currency: INR")).toBe("INR");
  });
});
