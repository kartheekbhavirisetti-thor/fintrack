import type { SupabaseClient } from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BudgetCard } from "@/components/fintrack/budget-card";
import { GoalCard } from "@/components/fintrack/goal-card";
import {
  createUserBudget,
  deleteUserBudget,
  fetchUserBudgets,
  formatBudgetError,
  updateUserBudget,
} from "@/lib/budgets";
import type { BudgetRow, Database, GoalRow } from "@/lib/database.types";
import {
  calculateBudgetProgress,
  calculateGoalSummary,
  getMonthRange,
  isValidMonthKey,
  shiftMonthKey,
  validateBudget,
  validateGoal,
  type Budget,
  type Goal,
  type Transaction,
} from "@/lib/finance";
import {
  createUserGoal,
  deleteUserGoal,
  fetchUserGoals,
  formatGoalError,
  updateUserGoal,
} from "@/lib/goals";

vi.mock("@/components/providers", () => ({
  usePreferences: () => ({
    currency: "INR",
    setCurrency: vi.fn(),
    theme: "light",
    setTheme: vi.fn(),
    money: (amount: number) => `₹${amount}`,
    compactMoney: (amount: number) => `₹${amount}`,
  }),
}));

function makeBudgetRow(overrides: Partial<BudgetRow> = {}): BudgetRow {
  return {
    id: "budget-1",
    user_id: "user-123",
    category: "Food",
    monthly_limit: 15000,
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    ...overrides,
  };
}

function makeGoalRow(overrides: Partial<GoalRow> = {}): GoalRow {
  return {
    id: "goal-1",
    user_id: "user-123",
    name: "Emergency Fund",
    target_amount: 100000,
    current_amount: 45000,
    target_date: "2027-06-30",
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-1",
    description: "Groceries",
    amount: 3000,
    currency: "INR",
    type: "expense",
    category: "Food",
    date: "2026-12-05",
    paymentMethod: "UPI",
    status: "Completed",
    notes: "",
    unsaved: false,
    ...overrides,
  };
}

describe("Supabase budgets CRUD service", () => {
  it("fetches only the authenticated user's budgets and maps monthly_limit cleanly", async () => {
    const order = vi.fn().mockResolvedValue({
      data: [
        makeBudgetRow({
          id: "b-1",
          category: "Food",
          monthly_limit: "12500.50" as unknown as number,
        }),
        makeBudgetRow({ id: "b-2", category: "Housing", monthly_limit: 25000 }),
      ],
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const budgets = await fetchUserBudgets("user-123", mockClient);

    expect(from).toHaveBeenCalledWith("budgets");
    expect(eq).toHaveBeenCalledWith("user_id", "user-123");
    expect(budgets).toHaveLength(2);
    expect(budgets[0]?.limit).toBe(12500.5);
  });

  it("creates a validated budget scoped to the signed-in user and rejects duplicates cleanly", async () => {
    const single = vi
      .fn()
      .mockResolvedValueOnce({ data: makeBudgetRow(), error: null })
      .mockResolvedValueOnce({
        data: null,
        error: {
          code: "23505",
          message: "duplicate key value violates unique constraint budgets_user_category_unique",
        },
      });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    const from = vi.fn().mockReturnValue({ insert });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const created = await createUserBudget(
      "user-123",
      { category: "Food", limit: 15000 },
      mockClient,
    );
    expect(insert).toHaveBeenCalledWith({
      user_id: "user-123",
      category: "Food",
      monthly_limit: 15000,
    });
    expect(created.limit).toBe(15000);

    await expect(
      createUserBudget("user-123", { category: "Food", limit: 15000 }, mockClient),
    ).rejects.toThrow(/already exists/i);
  });

  it("updates and deletes budgets with strict id + user_id scoping", async () => {
    const updateMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: makeBudgetRow({ monthly_limit: 18000 }), error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const updateSelect = vi.fn().mockReturnValue({ maybeSingle: updateMaybeSingle });
    const updateEqUser = vi.fn().mockReturnValue({ select: updateSelect });
    const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
    const update = vi.fn().mockReturnValue({ eq: updateEqId });

    const deleteMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "budget-1" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const deleteSelect = vi.fn().mockReturnValue({ maybeSingle: deleteMaybeSingle });
    const deleteEqUser = vi.fn().mockReturnValue({ select: deleteSelect });
    const deleteEqId = vi.fn().mockReturnValue({ eq: deleteEqUser });
    const del = vi.fn().mockReturnValue({ eq: deleteEqId });

    const from = vi.fn().mockReturnValue({ update, delete: del });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const updated = await updateUserBudget(
      "user-123",
      "budget-1",
      { category: "Food", limit: 18000 },
      mockClient,
    );
    expect(updateEqId).toHaveBeenCalledWith("id", "budget-1");
    expect(updateEqUser).toHaveBeenCalledWith("user_id", "user-123");
    expect(updated.limit).toBe(18000);

    await expect(
      updateUserBudget("other-user", "budget-1", { category: "Food", limit: 18000 }, mockClient),
    ).rejects.toThrow(/permission|not found/i);

    await expect(deleteUserBudget("user-123", "budget-1", mockClient)).resolves.toBeUndefined();
    expect(deleteEqId).toHaveBeenCalledWith("id", "budget-1");
    expect(deleteEqUser).toHaveBeenCalledWith("user_id", "user-123");

    await expect(deleteUserBudget("other-user", "budget-1", mockClient)).rejects.toThrow(
      /permission|not found/i,
    );
  });

  it("validates budget fields against database constraints and translates errors", () => {
    expect(validateBudget({ category: "Food", limit: 1000.25 }).ok).toBe(true);
    expect(validateBudget({ category: "Salary", limit: 1000 }).ok).toBe(false);
    expect(validateBudget({ category: "Food", limit: 0 }).ok).toBe(false);
    expect(validateBudget({ category: "Food", limit: 10.123 }).ok).toBe(false);
    expect(formatBudgetError({ code: "23505", message: "duplicate key" })).toMatch(
      /already exists/i,
    );
  });
});

describe("budget spending calculations, month range helpers, and currency separation", () => {
  const budgets: Budget[] = [
    { id: "b-food", category: "Food", limit: 10000 },
    { id: "b-shop", category: "Shopping", limit: 5000 },
    { id: "b-util", category: "Utilities", limit: 4000 },
  ];

  const transactions: Transaction[] = [
    // Matching month (Dec 2026) and currency (INR) expenses
    makeTx({ id: "t1", category: "Food", amount: 8500, currency: "INR", date: "2026-12-03" }),
    makeTx({ id: "t2", category: "Shopping", amount: 6200, currency: "INR", date: "2026-12-06" }),
    // Income in same month — must NOT be counted as spending
    makeTx({
      id: "t3",
      type: "income",
      category: "Salary",
      amount: 90000,
      currency: "INR",
      date: "2026-12-01",
    }),
    // Expense from previous month — must NOT be counted in December
    makeTx({ id: "t4", category: "Food", amount: 4000, currency: "INR", date: "2026-11-28" }),
    // Expense in a DIFFERENT currency (USD) — must NEVER be summed into INR budgets
    makeTx({ id: "t5", category: "Food", amount: 120, currency: "USD", date: "2026-12-04" }),
    makeTx({ id: "t6", category: "Utilities", amount: 55.5, currency: "EUR", date: "2026-12-05" }),
  ];

  it("calculates spent, remaining, percent, and warnings using only matching-month same-currency expenses", () => {
    const result = calculateBudgetProgress(budgets, transactions, "2026-12", "INR");

    const food = result.items.find((i) => i.category === "Food");
    const shopping = result.items.find((i) => i.category === "Shopping");
    const utilities = result.items.find((i) => i.category === "Utilities");

    expect(food).toMatchObject({ spent: 8500, remaining: 1500, status: "approaching" });
    expect(food?.percent).toBeCloseTo(85);
    expect(shopping).toMatchObject({ spent: 6200, remaining: -1200, status: "exceeded" });
    expect(shopping?.percent).toBeCloseTo(124);
    expect(utilities).toMatchObject({ spent: 0, remaining: 4000, status: "normal" });

    expect(result.totalBudget).toBe(19000);
    expect(result.totalSpent).toBe(14700);
    expect(result.totalRemaining).toBe(4300);

    // Other currencies are grouped separately, never added to INR totals
    expect(result.otherCurrencyExpenses).toHaveLength(2);
    expect(result.otherCurrencyExpenses.find((g) => g.currency === "USD")).toMatchObject({
      currency: "USD",
      totalSpent: 120,
      count: 1,
    });
    expect(result.otherCurrencyExpenses.find((g) => g.currency === "EUR")).toMatchObject({
      currency: "EUR",
      totalSpent: 55.5,
      count: 1,
    });
  });

  it("handles empty budgets and empty transactions cleanly", () => {
    const empty = calculateBudgetProgress([], [], "2026-12", "INR");
    expect(empty.items).toEqual([]);
    expect(empty.totalBudget).toBe(0);
    expect(empty.totalSpent).toBe(0);
    expect(empty.totalRemaining).toBe(0);
    expect(empty.overallPercent).toBe(0);
    expect(empty.otherCurrencyExpenses).toEqual([]);

    expect(isValidMonthKey("2026-12")).toBe(true);
    expect(isValidMonthKey("2026-13")).toBe(false);
    expect(getMonthRange("2026-02")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(shiftMonthKey("2026-01", -1)).toBe("2025-12");
  });
});

describe("Supabase savings goals CRUD service & calculations", () => {
  it("fetches only the authenticated user's goals and maps numeric amounts cleanly", async () => {
    const orderSecond = vi.fn().mockResolvedValue({
      data: [
        makeGoalRow({
          id: "g-1",
          target_amount: "250000.50" as unknown as number,
          current_amount: "50000.25" as unknown as number,
        }),
      ],
      error: null,
    });
    const orderFirst = vi.fn().mockReturnValue({ order: orderSecond });
    const eq = vi.fn().mockReturnValue({ order: orderFirst });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const goals = await fetchUserGoals("user-123", mockClient);

    expect(from).toHaveBeenCalledWith("goals");
    expect(eq).toHaveBeenCalledWith("user_id", "user-123");
    expect(goals[0]?.target).toBe(250000.5);
    expect(goals[0]?.current).toBe(50000.25);
  });

  it("creates, updates, and deletes goals with strict user_id scoping and DB constraint validation", async () => {
    const single = vi.fn().mockResolvedValue({ data: makeGoalRow(), error: null });
    const insertSelect = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select: insertSelect });

    const updateMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: makeGoalRow({ current_amount: 60000 }), error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const updateSelect = vi.fn().mockReturnValue({ maybeSingle: updateMaybeSingle });
    const updateEqUser = vi.fn().mockReturnValue({ select: updateSelect });
    const updateEqId = vi.fn().mockReturnValue({ eq: updateEqUser });
    const update = vi.fn().mockReturnValue({ eq: updateEqId });

    const deleteMaybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "goal-1" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const deleteSelect = vi.fn().mockReturnValue({ maybeSingle: deleteMaybeSingle });
    const deleteEqUser = vi.fn().mockReturnValue({ select: deleteSelect });
    const deleteEqId = vi.fn().mockReturnValue({ eq: deleteEqUser });
    const del = vi.fn().mockReturnValue({ eq: deleteEqId });

    const from = vi.fn().mockReturnValue({ insert, update, delete: del });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const created = await createUserGoal(
      "user-123",
      {
        name: "  Emergency Fund ",
        target: 100000,
        current: 45000,
        targetDate: "2027-06-30",
      },
      mockClient,
      { today: "2026-12-07" },
    );
    expect(insert).toHaveBeenCalledWith({
      user_id: "user-123",
      name: "Emergency Fund",
      target_amount: 100000,
      current_amount: 45000,
      target_date: "2027-06-30",
    });
    expect(created.name).toBe("Emergency Fund");

    const updated = await updateUserGoal(
      "user-123",
      "goal-1",
      {
        name: "Emergency Fund",
        target: 100000,
        current: 60000,
        targetDate: "2026-11-01", // Existing goal can still be edited even if date passed
      },
      mockClient,
    );
    expect(updateEqId).toHaveBeenCalledWith("id", "goal-1");
    expect(updateEqUser).toHaveBeenCalledWith("user_id", "user-123");
    expect(updated.current).toBe(60000);

    await expect(
      updateUserGoal(
        "other-user",
        "goal-1",
        { name: "Emergency Fund", target: 100000, current: 60000, targetDate: "2027-06-30" },
        mockClient,
      ),
    ).rejects.toThrow(/permission|not found/i);

    await expect(deleteUserGoal("user-123", "goal-1", mockClient)).resolves.toBeUndefined();
    await expect(deleteUserGoal("other-user", "goal-1", mockClient)).rejects.toThrow(
      /permission|not found/i,
    );
  });

  it("validates goal amounts, names, and dates and calculates summaries accurately", () => {
    expect(
      validateGoal(
        { name: "Home Down Payment", target: 500000, current: 0, targetDate: "2027-01-01" },
        { today: "2026-12-07" },
      ).ok,
    ).toBe(true);

    expect(
      validateGoal(
        { name: "A", target: 0, current: -5, targetDate: "2026-02-30" },
        { today: "2026-12-07" },
      ).ok,
    ).toBe(false);

    expect(
      validateGoal(
        { name: "Past Goal", target: 1000, current: 0, targetDate: "2026-12-01" },
        { today: "2026-12-07" },
      ).ok,
    ).toBe(false);

    expect(formatGoalError(new Error("new row violates row-level security policy"))).toMatch(
      /permission/i,
    );

    const goals: Goal[] = [
      { id: "1", name: "Emergency", target: 100000, current: 100000, targetDate: "2027-01-01" },
      { id: "2", name: "Travel", target: 50000, current: 25000, targetDate: "2027-06-01" },
    ];
    expect(calculateGoalSummary(goals)).toEqual({
      totalSaved: 125000,
      totalTarget: 150000,
      totalRemaining: 25000,
      overallPercent: 83,
      completedCount: 1,
    });

    expect(calculateGoalSummary([])).toEqual({
      totalSaved: 0,
      totalTarget: 0,
      totalRemaining: 0,
      overallPercent: 0,
      completedCount: 0,
    });
  });
});

describe("BudgetCard and GoalCard UI interactions", () => {
  it("renders over-budget warning and wires edit/delete actions on BudgetCard", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <BudgetCard
        category="Food"
        spent={12000}
        limit={10000}
        currency="INR"
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByText("Over budget")).toBeTruthy();
    expect(screen.getByText("120% used")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Edit Food budget"));
    expect(onEdit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Delete Food budget"));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("renders goal progress and wires view/edit/delete actions on GoalCard", () => {
    const onView = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const goal: Goal = {
      id: "goal-1",
      name: "Emergency Fund",
      target: 100000,
      current: 45000,
      targetDate: "2027-06-30",
    };

    render(
      <GoalCard goal={goal} currency="INR" onView={onView} onEdit={onEdit} onDelete={onDelete} />,
    );

    expect(screen.getByText("Emergency Fund")).toBeTruthy();
    expect(screen.getByText("45%")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("View Emergency Fund"));
    expect(onView).toHaveBeenCalledWith(goal);

    fireEvent.click(screen.getByLabelText("Edit Emergency Fund"));
    expect(onEdit).toHaveBeenCalledWith(goal);

    fireEvent.click(screen.getByLabelText("Delete Emergency Fund"));
    expect(onDelete).toHaveBeenCalledWith(goal);
  });
});
