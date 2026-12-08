import type { SupabaseClient } from "@supabase/supabase-js";

import type { BudgetRow, Database } from "@/lib/database.types";
import { validateBudget, type Budget, type BudgetInput } from "@/lib/finance";
import { getSupabaseClient } from "@/lib/supabase";

export const budgetsQueryKeys = {
  all: ["budgets"] as const,
  byUser: (userId: string) => ["budgets", userId] as const,
};

/** Converts a database row from public.budgets into the app's Budget shape. */
export function mapBudgetRow(row: BudgetRow): Budget {
  return {
    id: row.id,
    category: row.category,
    limit: Number(row.monthly_limit),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Translates Supabase/PostgreSQL errors into clear, safe messages for end users. */
export function formatBudgetError(error: unknown): string {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";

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
    code === "23505" ||
    normalized.includes("duplicate key") ||
    normalized.includes("budgets_user_category_unique")
  ) {
    return "A budget for this category already exists. Edit the existing budget instead.";
  }
  if (!raw) return "Something went wrong while saving your budget. Please try again.";
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "You do not have permission to modify this budget. Please sign in again.";
  }
  if (normalized.includes("jwt expired") || normalized.includes("not authenticated")) {
    return "Your session has expired. Please sign in again.";
  }
  if (normalized.includes("check constraint")) {
    return "Budget values are outside the allowed limits. Please review the form and try again.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Unable to reach the database right now. Check your connection and try again.";
  }

  return raw;
}

function assertUserId(userId: string): string {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new Error("You must be signed in to manage budgets.");
  }
  return trimmed;
}

function assertBudgetId(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) {
    throw new Error("Invalid budget identifier.");
  }
  return trimmed;
}

function toDbPayload(input: BudgetInput) {
  const validated = validateBudget(input);
  if (!validated.ok) {
    const firstError = Object.values(validated.errors)[0];
    throw new Error(firstError ?? "Please fix the highlighted budget fields.");
  }
  return {
    category: validated.data.category.trim(),
    monthly_limit: Math.round(validated.data.limit * 100) / 100,
  };
}

/** Fetches all budgets owned by the signed-in user, ordered alphabetically by category. */
export async function fetchUserBudgets(
  userId: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Budget[]> {
  const uid = assertUserId(userId);
  const { data, error } = await client
    .from("budgets")
    .select("*")
    .eq("user_id", uid)
    .order("category", { ascending: true });

  if (error) {
    throw new Error(formatBudgetError(error));
  }

  return (data ?? []).map(mapBudgetRow);
}

/** Inserts a validated monthly budget scoped strictly to the signed-in user. */
export async function createUserBudget(
  userId: string,
  input: BudgetInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Budget> {
  const uid = assertUserId(userId);
  const payload = toDbPayload(input);

  const { data, error } = await client
    .from("budgets")
    .insert({
      user_id: uid,
      ...payload,
    })
    .select("*")
    .single();

  if (error) {
    throw new Error(formatBudgetError(error));
  }

  return mapBudgetRow(data);
}

/** Updates a validated monthly budget owned by the signed-in user. */
export async function updateUserBudget(
  userId: string,
  id: string,
  input: BudgetInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Budget> {
  const uid = assertUserId(userId);
  const budgetId = assertBudgetId(id);
  const payload = toDbPayload(input);

  const { data, error } = await client
    .from("budgets")
    .update(payload)
    .eq("id", budgetId)
    .eq("user_id", uid)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(formatBudgetError(error));
  }

  if (!data) {
    throw new Error("Budget not found or you do not have permission to edit it.");
  }

  return mapBudgetRow(data);
}

/** Deletes a monthly budget owned by the signed-in user. */
export async function deleteUserBudget(
  userId: string,
  id: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<void> {
  const uid = assertUserId(userId);
  const budgetId = assertBudgetId(id);

  const { data, error } = await client
    .from("budgets")
    .delete()
    .eq("id", budgetId)
    .eq("user_id", uid)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatBudgetError(error));
  }

  if (!data) {
    throw new Error("Budget not found or you do not have permission to delete it.");
  }
}
