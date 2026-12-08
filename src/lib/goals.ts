import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, GoalRow } from "@/lib/database.types";
import { validateGoal, type Goal, type GoalInput } from "@/lib/finance";
import { getSupabaseClient } from "@/lib/supabase";

export const goalsQueryKeys = {
  all: ["goals"] as const,
  byUser: (userId: string) => ["goals", userId] as const,
};

/** Converts a database row from public.goals into the app's Goal shape. */
export function mapGoalRow(row: GoalRow): Goal {
  return {
    id: row.id,
    name: row.name,
    target: Number(row.target_amount),
    current: Number(row.current_amount),
    targetDate: row.target_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Translates Supabase/PostgreSQL errors into clear, safe messages for end users. */
export function formatGoalError(error: unknown): string {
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

  if (!raw) return "Something went wrong while saving your savings goal. Please try again.";
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "You do not have permission to modify this savings goal. Please sign in again.";
  }
  if (normalized.includes("jwt expired") || normalized.includes("not authenticated")) {
    return "Your session has expired. Please sign in again.";
  }
  if (normalized.includes("check constraint")) {
    return "Savings goal values are outside the allowed limits. Please review the form and try again.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Unable to reach the database right now. Check your connection and try again.";
  }

  return raw;
}

function assertUserId(userId: string): string {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new Error("You must be signed in to manage savings goals.");
  }
  return trimmed;
}

function assertGoalId(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) {
    throw new Error("Invalid savings goal identifier.");
  }
  return trimmed;
}

function toDbPayload(
  input: GoalInput,
  options?: { allowPastTargetDate?: boolean; today?: string },
) {
  const validated = validateGoal(input, options);
  if (!validated.ok) {
    const firstError = Object.values(validated.errors)[0];
    throw new Error(firstError ?? "Please fix the highlighted savings goal fields.");
  }
  return {
    name: validated.data.name.trim(),
    target_amount: Math.round(validated.data.target * 100) / 100,
    current_amount: Math.round(validated.data.current * 100) / 100,
    target_date: validated.data.targetDate,
  };
}

/** Fetches all savings goals owned by the signed-in user, ordered by target date ascending. */
export async function fetchUserGoals(
  userId: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Goal[]> {
  const uid = assertUserId(userId);
  const { data, error } = await client
    .from("goals")
    .select("*")
    .eq("user_id", uid)
    .order("target_date", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(formatGoalError(error));
  }

  return (data ?? []).map(mapGoalRow);
}

/** Inserts a validated savings goal scoped strictly to the signed-in user. */
export async function createUserGoal(
  userId: string,
  input: GoalInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
  options?: { today?: string },
): Promise<Goal> {
  const uid = assertUserId(userId);
  const payload = toDbPayload(input, { allowPastTargetDate: false, ...options });

  const { data, error } = await client
    .from("goals")
    .insert({
      user_id: uid,
      ...payload,
    })
    .select("*")
    .single();

  if (error) {
    throw new Error(formatGoalError(error));
  }

  return mapGoalRow(data);
}

/** Updates a validated savings goal owned by the signed-in user. */
export async function updateUserGoal(
  userId: string,
  id: string,
  input: GoalInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Goal> {
  const uid = assertUserId(userId);
  const goalId = assertGoalId(id);
  const payload = toDbPayload(input, { allowPastTargetDate: true });

  const { data, error } = await client
    .from("goals")
    .update(payload)
    .eq("id", goalId)
    .eq("user_id", uid)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(formatGoalError(error));
  }

  if (!data) {
    throw new Error("Savings goal not found or you do not have permission to edit it.");
  }

  return mapGoalRow(data);
}

/** Deletes a savings goal owned by the signed-in user. */
export async function deleteUserGoal(
  userId: string,
  id: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<void> {
  const uid = assertUserId(userId);
  const goalId = assertGoalId(id);

  const { data, error } = await client
    .from("goals")
    .delete()
    .eq("id", goalId)
    .eq("user_id", uid)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatGoalError(error));
  }

  if (!data) {
    throw new Error("Savings goal not found or you do not have permission to delete it.");
  }
}
