import { describe, expect, it } from "vitest";

import { budgetStatus, getRange, progressPercent, validateTransaction } from "@/lib/finance";

const valid = {
  description: "Groceries",
  amount: 450,
  currency: "INR",
  type: "expense",
  category: "Food",
  date: "2026-11-20",
  paymentMethod: "UPI",
  notes: "",
};

describe("transaction validation", () => {
  it("accepts a complete income or expense", () => {
    expect(validateTransaction(valid).ok).toBe(true);
    expect(validateTransaction({ ...valid, type: "income", category: "Salary" }).ok).toBe(true);
  });

  it("rejects a missing description, a zero amount and a missing date", () => {
    const result = validateTransaction({ ...valid, description: " ", amount: 0, date: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["amount", "date", "description"]);
    }
  });

  it("rejects a category that does not belong to the transaction type", () => {
    const result = validateTransaction({ ...valid, type: "income", category: "Food" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.category).toBeDefined();
  });

  it("rejects a currency outside the supported list", () => {
    expect(validateTransaction({ ...valid, currency: "CHF" }).ok).toBe(false);
  });

  it("enforces database constraints on status, calendar dates, decimals, and length limits", () => {
    const pending = validateTransaction({ ...valid, status: "Pending" });
    expect(pending.ok).toBe(true);
    if (pending.ok) expect(pending.data.status).toBe("Pending");

    expect(validateTransaction({ ...valid, status: "Cancelled" }).ok).toBe(false);
    expect(validateTransaction({ ...valid, date: "2026-02-30" }).ok).toBe(false);
    expect(validateTransaction({ ...valid, amount: 12.345 }).ok).toBe(false);
    expect(validateTransaction({ ...valid, amount: 1_000_000_001 }).ok).toBe(false);
    expect(validateTransaction({ ...valid, notes: "a".repeat(301) }).ok).toBe(false);
  });
});

describe("budget states", () => {
  it("is normal below the warning level, approaching near the limit and exceeded above it", () => {
    expect(budgetStatus(5_000, 10_000)).toBe("normal");
    expect(budgetStatus(8_000, 10_000)).toBe("approaching");
    expect(budgetStatus(10_000, 10_000)).toBe("approaching");
    expect(budgetStatus(10_001, 10_000)).toBe("exceeded");
  });
});

describe("goal progress", () => {
  it("is a whole percentage that never passes 100", () => {
    expect(progressPercent(45_000, 120_000)).toBe(38);
    expect(progressPercent(130_000, 120_000)).toBe(100);
  });
});

describe("date ranges", () => {
  it("covers whole calendar periods around today", () => {
    expect(getRange("this-week", "2026-11-26")).toEqual({ start: "2026-11-23", end: "2026-11-29" });
    expect(getRange("last-month", "2026-11-26")).toEqual({
      start: "2026-10-01",
      end: "2026-10-31",
    });
    expect(getRange("last-3-months", "2026-11-26")).toEqual({
      start: "2026-09-01",
      end: "2026-11-30",
    });
  });
});
