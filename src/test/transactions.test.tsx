import type { SupabaseClient } from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TransactionTable } from "@/components/fintrack/transaction-table";
import type { Database, TransactionRow } from "@/lib/database.types";
import {
  balanceAt,
  buildSeries,
  categoryBreakdown,
  filterByCurrency,
  getTransactionCurrencies,
  groupTransactionsByCurrency,
  savingsRate,
  summarize,
  summarizeByCurrency,
  weekdayPattern,
  type Transaction,
  type TransactionInput,
} from "@/lib/finance";
import {
  createUserTransaction,
  deleteUserTransaction,
  fetchUserTransactions,
  formatTransactionError,
  mapTransactionRow,
  updateUserTransaction,
} from "@/lib/transactions";

function makeRow(overrides: Partial<TransactionRow> = {}): TransactionRow {
  return {
    id: "tx-1",
    user_id: "user-123",
    description: "Monthly Salary",
    amount: 75000,
    currency: "INR",
    type: "income",
    category: "Salary",
    date: "2026-12-01",
    payment_method: "Bank Transfer",
    status: "Completed",
    notes: "December payout",
    import_id: null,
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-1",
    description: "Groceries",
    amount: 1200,
    currency: "INR",
    type: "expense",
    category: "Food",
    date: "2026-12-03",
    paymentMethod: "UPI",
    status: "Completed",
    notes: "",
    unsaved: false,
    ...overrides,
  };
}

describe("Supabase transactions CRUD service", () => {
  it("fetches only the authenticated user's transactions and maps snake_case columns", async () => {
    const orderSecond = vi.fn().mockResolvedValue({
      data: [
        makeRow({ id: "tx-2", amount: "42.50" as unknown as number, currency: "USD" }),
        makeRow({ id: "tx-1" }),
      ],
      error: null,
    });
    const orderFirst = vi.fn().mockReturnValue({ order: orderSecond });
    const eq = vi.fn().mockReturnValue({ order: orderFirst });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const rows = await fetchUserTransactions("user-123", mockClient);

    expect(from).toHaveBeenCalledWith("transactions");
    expect(eq).toHaveBeenCalledWith("user_id", "user-123");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.amount).toBe(42.5);
    expect(rows[0]?.currency).toBe("USD");
    expect(rows[0]?.paymentMethod).toBe("Bank Transfer");
    expect(rows[0]?.unsaved).toBe(false);
  });

  it("returns an empty array cleanly when the user has no transactions", async () => {
    const orderSecond = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderFirst = vi.fn().mockReturnValue({ order: orderSecond });
    const eq = vi.fn().mockReturnValue({ order: orderFirst });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const rows = await fetchUserTransactions("user-empty", mockClient);
    expect(rows).toEqual([]);
  });

  it("creates a validated transaction scoped to the signed-in user", async () => {
    const insertedRow = makeRow({
      id: "tx-new",
      description: "Cloud Hosting",
      amount: 29.99,
      currency: "USD",
      type: "expense",
      category: "Utilities",
      date: "2026-12-05",
      payment_method: "Credit Card",
      status: "Pending",
      notes: "Monthly invoice",
    });
    const single = vi.fn().mockResolvedValue({ data: insertedRow, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    const from = vi.fn().mockReturnValue({ insert });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const input: TransactionInput = {
      description: "  Cloud Hosting  ",
      amount: 29.99,
      currency: "USD",
      type: "expense",
      category: "Utilities",
      date: "2026-12-05",
      paymentMethod: "Credit Card",
      status: "Pending",
      notes: "  Monthly invoice  ",
    };

    const created = await createUserTransaction("user-123", input, mockClient);

    expect(insert).toHaveBeenCalledWith({
      user_id: "user-123",
      description: "Cloud Hosting",
      amount: 29.99,
      currency: "USD",
      type: "expense",
      category: "Utilities",
      date: "2026-12-05",
      payment_method: "Credit Card",
      status: "Pending",
      notes: "Monthly invoice",
    });
    expect(created.id).toBe("tx-new");
    expect(created.status).toBe("Pending");
  });

  it("rejects invalid transaction input before calling Supabase", async () => {
    const from = vi.fn();
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    await expect(
      createUserTransaction(
        "user-123",
        {
          description: "A",
          amount: -10,
          currency: "INR",
          type: "expense",
          category: "Food",
          date: "2026-02-30",
          paymentMethod: "UPI",
          status: "Completed",
          notes: "",
        },
        mockClient,
      ),
    ).rejects.toThrow();

    expect(from).not.toHaveBeenCalled();
  });

  it("updates a transaction with strict id + user_id scoping and rejects unauthorized edits", async () => {
    const updatedRow = makeRow({ id: "tx-1", description: "Updated Groceries", amount: 1500 });
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: updatedRow, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eqUser = vi.fn().mockReturnValue({ select });
    const eqId = vi.fn().mockReturnValue({ eq: eqUser });
    const update = vi.fn().mockReturnValue({ eq: eqId });
    const from = vi.fn().mockReturnValue({ update });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const validInput: TransactionInput = {
      description: "Updated Groceries",
      amount: 1500,
      currency: "INR",
      type: "expense",
      category: "Food",
      date: "2026-12-04",
      paymentMethod: "UPI",
      status: "Completed",
      notes: "",
    };

    const updated = await updateUserTransaction("user-123", "tx-1", validInput, mockClient);
    expect(eqId).toHaveBeenCalledWith("id", "tx-1");
    expect(eqUser).toHaveBeenCalledWith("user_id", "user-123");
    expect(updated.description).toBe("Updated Groceries");

    // Second call simulates RLS/ownership mismatch (0 rows returned).
    await expect(
      updateUserTransaction("other-user", "tx-1", validInput, mockClient),
    ).rejects.toThrow(/permission|not found/i);
  });

  it("deletes a transaction with strict id + user_id scoping", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "tx-1" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eqUser = vi.fn().mockReturnValue({ select });
    const eqId = vi.fn().mockReturnValue({ eq: eqUser });
    const del = vi.fn().mockReturnValue({ eq: eqId });
    const from = vi.fn().mockReturnValue({ delete: del });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    await expect(deleteUserTransaction("user-123", "tx-1", mockClient)).resolves.toBeUndefined();
    expect(eqId).toHaveBeenCalledWith("id", "tx-1");
    expect(eqUser).toHaveBeenCalledWith("user_id", "user-123");

    await expect(deleteUserTransaction("other-user", "tx-1", mockClient)).rejects.toThrow(
      /permission|not found/i,
    );
  });

  it("maps rows and translates RLS/database errors into safe user messages", () => {
    const mapped = mapTransactionRow(makeRow({ status: "Pending" }));
    expect(mapped.status).toBe("Pending");
    expect(mapped.unsaved).toBe(false);

    expect(formatTransactionError(new Error("new row violates row-level security policy"))).toMatch(
      /permission/i,
    );
    expect(formatTransactionError(new Error("JWT expired"))).toMatch(/session has expired/i);
    expect(formatTransactionError(new Error("violates check constraint"))).toMatch(
      /allowed limits/i,
    );
  });
});

describe("multi-currency grouping, calculations, and empty states", () => {
  const mixedTransactions: Transaction[] = [
    makeTx({
      id: "1",
      type: "income",
      category: "Salary",
      amount: 100_000,
      currency: "INR",
      date: "2026-12-01",
    }),
    makeTx({
      id: "2",
      type: "expense",
      category: "Food",
      amount: 15_000,
      currency: "INR",
      date: "2026-12-02",
    }),
    makeTx({
      id: "3",
      type: "expense",
      category: "Housing",
      amount: 25_000,
      currency: "INR",
      date: "2026-12-03",
    }),
    makeTx({
      id: "4",
      type: "income",
      category: "Freelance",
      amount: 2_000,
      currency: "USD",
      date: "2026-12-02",
    }),
    makeTx({
      id: "5",
      type: "expense",
      category: "Utilities",
      amount: 250.5,
      currency: "USD",
      date: "2026-12-04",
    }),
  ];

  it("groups transactions strictly by currency without ever adding different currencies together", () => {
    const grouped = groupTransactionsByCurrency(mixedTransactions);
    expect(grouped.get("INR")).toHaveLength(3);
    expect(grouped.get("USD")).toHaveLength(2);

    const summaries = summarizeByCurrency(mixedTransactions, "INR");
    expect(summaries).toEqual([
      { currency: "INR", income: 100_000, expenses: 40_000, net: 60_000, count: 3 },
      { currency: "USD", income: 2_000, expenses: 250.5, net: 1_749.5, count: 2 },
    ]);

    // Preferred currency comes first when present.
    expect(getTransactionCurrencies(mixedTransactions, "USD")).toEqual(["USD", "INR"]);
  });

  it("computes accurate per-currency balances, category breakdowns, and series", () => {
    const inrOnly = filterByCurrency(mixedTransactions, "INR");
    expect(balanceAt(inrOnly, "2026-12-05", 0)).toBe(60_000);
    expect(balanceAt(inrOnly, "2026-12-02", 0)).toBe(85_000);

    const breakdown = categoryBreakdown(inrOnly);
    expect(breakdown[0]?.category).toBe("Housing");
    expect(breakdown[0]?.amount).toBe(25_000);
    expect(breakdown[0]?.share).toBeCloseTo(62.5);
    expect(breakdown[1]?.category).toBe("Food");
    expect(breakdown[1]?.share).toBeCloseTo(37.5);

    const series = buildSeries(inrOnly, { start: "2026-12-01", end: "2026-12-04" }, "day");
    expect(series).toHaveLength(4);
    expect(series[0]?.income).toBe(100_000);
    expect(series[1]?.expenses).toBe(15_000);
    expect(series[2]?.expenses).toBe(25_000);
  });

  it("handles completely empty transaction lists without NaN or errors", () => {
    expect(summarize([])).toEqual({ income: 0, expenses: 0, net: 0, count: 0 });
    expect(summarizeByCurrency([], "INR")).toEqual([]);
    expect(getTransactionCurrencies([], "INR")).toEqual([]);
    expect(categoryBreakdown([])).toEqual([]);
    expect(balanceAt([], "2026-12-07", 0)).toBe(0);
    expect(savingsRate(0, 0)).toBe(0);
    expect(
      weekdayPattern([], { start: "2026-12-01", end: "2026-12-07" }).every((d) => d.average === 0),
    ).toBe(true);
  });
});

describe("TransactionTable empty state, currency rendering, and CRUD callbacks", () => {
  it("renders a useful empty state when no transactions exist", () => {
    render(
      <TransactionTable
        transactions={[]}
        emptyTitle="No transactions yet"
        emptyDescription="Add your first income or expense."
      />,
    );

    expect(screen.getByText("No transactions yet")).toBeTruthy();
    expect(screen.getByText("Add your first income or expense.")).toBeTruthy();
  });

  it("displays each transaction in its own currency and wires view, edit, and delete callbacks", () => {
    const onView = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    const rows = [
      makeTx({ id: "tx-inr", description: "Fresh Market", amount: 850, currency: "INR" }),
      makeTx({ id: "tx-usd", description: "Domain Renewal", amount: 14.99, currency: "USD" }),
    ];

    render(
      <TransactionTable transactions={rows} onView={onView} onEdit={onEdit} onDelete={onDelete} />,
    );

    expect(screen.getAllByText("INR").length).toBeGreaterThan(0);
    expect(screen.getAllByText("USD").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByLabelText("View Fresh Market"));
    expect(onView).toHaveBeenCalledWith(rows[0]);

    fireEvent.click(screen.getByLabelText("Edit Domain Renewal"));
    expect(onEdit).toHaveBeenCalledWith(rows[1]);

    fireEvent.click(screen.getByLabelText("Delete Fresh Market"));
    expect(onDelete).toHaveBeenCalledWith(rows[0]);
  });
});
