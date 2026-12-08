import { addDays, parseISO } from "date-fns";

import { DEMO_TODAY, toISO, type Budget, type Goal, type Transaction } from "./finance";

/*
 * Illustrative demo data only. Everything here is generated from a fixed seed so the
 * preview looks the same on every visit; none of it belongs to a real person or account.
 * Replace this module with stored data when the backend is connected.
 */

export const DEMO_OPENING_BALANCE = 150_000;
const DEMO_START = "2025-01-01";

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function generateTransactions(): Transaction[] {
  const rand = createRng(20261126);
  const between = (min: number, max: number, step = 10) =>
    Math.round((min + rand() * (max - min)) / step) * step;
  const pick = (items: readonly string[]) => items[Math.floor(rand() * items.length)] ?? "";
  const pendingFrom = toISO(addDays(parseISO(DEMO_TODAY), -1));

  const list: Transaction[] = [];
  const add = (
    date: string,
    type: Transaction["type"],
    category: string,
    description: string,
    amount: number,
    paymentMethod: string,
  ) => {
    list.push({
      id: `demo-${list.length + 1}`,
      description,
      amount,
      currency: "INR",
      type,
      category,
      date,
      paymentMethod,
      status: type === "expense" && date >= pendingFrom ? "Pending" : "Completed",
      notes: "",
      unsaved: false,
    });
  };

  const food = ["Groceries", "Lunch", "Coffee shop", "Dinner out", "Food delivery", "Bakery"];
  const transport = ["Cab ride", "Metro card top-up", "Fuel", "Auto fare", "Parking"];
  const shopping = ["Clothing", "Online order", "Electronics accessory", "Home supplies", "Bookstore"];
  const fun = ["Movie tickets", "Streaming subscription", "Concert", "Weekend outing", "Gaming"];
  const other = ["Pharmacy", "Gift", "Haircut", "Donation", "Stationery"];
  const wallets = ["UPI", "UPI", "Debit Card", "Credit Card", "Cash"];

  const end = parseISO(DEMO_TODAY);
  for (let d = parseISO(DEMO_START); d <= end; d = addDays(d, 1)) {
    const date = toISO(d);
    const day = d.getDate();
    const month = d.getMonth();
    const year = d.getFullYear();

    if (day === 1) add(date, "income", "Salary", "Monthly salary", year >= 2026 ? 92_000 : 85_000, "Bank Transfer");
    if (day === 3) add(date, "expense", "Housing", "Apartment rent", year >= 2026 ? 24_000 : 22_000, "Bank Transfer");
    if (day === 8) add(date, "expense", "Utilities", "Electricity bill", between(1_800, 3_400), "Net Banking");
    if (day === 12) add(date, "expense", "Utilities", "Internet plan", 999, "Credit Card");
    if (day === 15) add(date, "expense", "Utilities", "Mobile recharge", 399, "UPI");
    if (day === 18) add(date, "expense", "Housing", "Home maintenance", between(1_200, 2_600), "UPI");
    if (day === 20 && rand() < 0.55) {
      add(date, "income", "Freelance", "Freelance project payment", between(12_000, 30_000, 500), "Bank Transfer");
    }
    if (day === 25 && month % 3 === 2) {
      add(date, "income", "Investments", "Dividend payout", between(3_000, 6_500, 50), "Bank Transfer");
    }

    if (rand() < 0.75) add(date, "expense", "Food", pick(food), between(120, 900), pick(wallets));
    if (rand() < 0.28) add(date, "expense", "Transportation", pick(transport), between(80, 620), pick(wallets));
    if (rand() < 0.17) add(date, "expense", "Shopping", pick(shopping), between(500, 4_500), pick(wallets));
    if (rand() < 0.12) add(date, "expense", "Entertainment", pick(fun), between(200, 1_800), pick(wallets));
    if (rand() < 0.07) add(date, "expense", "Others", pick(other), between(150, 2_000), pick(wallets));
  }

  return list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export const DEMO_TRANSACTIONS: Transaction[] = generateTransactions();

export const DEMO_BUDGETS: Budget[] = [
  { id: "budget-food", category: "Food", limit: 15_000 },
  { id: "budget-shopping", category: "Shopping", limit: 15_000 },
  { id: "budget-transportation", category: "Transportation", limit: 4_000 },
  { id: "budget-housing", category: "Housing", limit: 27_000 },
  { id: "budget-entertainment", category: "Entertainment", limit: 3_500 },
  { id: "budget-utilities", category: "Utilities", limit: 6_000 },
  { id: "budget-others", category: "Others", limit: 2_500 },
];

export const DEMO_GOALS: Goal[] = [
  { id: "goal-emergency", name: "Emergency fund", target: 300_000, current: 186_000, targetDate: "2027-06-30" },
  { id: "goal-vacation", name: "Family vacation", target: 120_000, current: 45_000, targetDate: "2027-03-31" },
  { id: "goal-laptop", name: "New laptop", target: 90_000, current: 81_000, targetDate: "2026-12-31" },
  { id: "goal-home", name: "Home down payment", target: 1_500_000, current: 240_000, targetDate: "2029-12-31" },
];
