import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, TransactionRow } from "@/lib/database.types";
import {
  DEFAULT_CURRENCY,
  isCurrencyCode,
  validateTransaction,
  type Transaction,
  type TransactionInput,
} from "@/lib/finance";
import { getSupabaseClient } from "@/lib/supabase";

export const transactionsQueryKeys = {
  all: ["transactions"] as const,
  byUser: (userId: string) => ["transactions", userId] as const,
};

/** Converts a database row from public.transactions into the app's Transaction shape. */
export function mapTransactionRow(row: TransactionRow): Transaction {
  return {
    id: row.id,
    description: row.description,
    amount: Number(row.amount),
    currency: isCurrencyCode(row.currency) ? row.currency : DEFAULT_CURRENCY,
    type: row.type === "income" ? "income" : "expense",
    category: row.category,
    date: row.date,
    paymentMethod: row.payment_method,
    status: row.status === "Pending" ? "Pending" : "Completed",
    notes: row.notes ?? "",
    importId: row.import_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    unsaved: false,
  };
}

/** Translates Supabase/PostgreSQL errors into clear, safe messages for end users. */
export function formatTransactionError(error: unknown): string {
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

  if (!raw) return "Something went wrong while saving your transaction. Please try again.";
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "You do not have permission to modify this transaction. Please sign in again.";
  }
  if (normalized.includes("jwt expired") || normalized.includes("not authenticated")) {
    return "Your session has expired. Please sign in again.";
  }
  if (normalized.includes("check constraint")) {
    return "Some transaction details are outside the allowed limits. Please review the form and try again.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Unable to reach the database right now. Check your connection and try again.";
  }

  return raw;
}

function assertUserId(userId: string): string {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new Error("You must be signed in to access your transactions.");
  }
  return trimmed;
}

function assertTransactionId(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) {
    throw new Error("Invalid transaction identifier.");
  }
  return trimmed;
}

function toDbPayload(input: TransactionInput) {
  const validated = validateTransaction(input);
  if (!validated.ok) {
    const firstError = Object.values(validated.errors)[0];
    throw new Error(firstError ?? "Please fix the highlighted transaction fields.");
  }
  const { data } = validated;
  return {
    description: data.description.trim(),
    amount: Math.round(data.amount * 100) / 100,
    currency: data.currency,
    type: data.type,
    category: data.category.trim(),
    date: data.date,
    payment_method: data.paymentMethod.trim(),
    status: data.status,
    notes: data.notes.trim(),
  };
}

/** Fetches all transactions owned by the signed-in user, newest date first. */
export async function fetchUserTransactions(
  userId: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Transaction[]> {
  const uid = assertUserId(userId);
  const { data, error } = await client
    .from("transactions")
    .select("*")
    .eq("user_id", uid)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(formatTransactionError(error));
  }

  return (data ?? []).map(mapTransactionRow);
}

/** Inserts a validated transaction scoped strictly to the signed-in user. */
export async function createUserTransaction(
  userId: string,
  input: TransactionInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Transaction> {
  const uid = assertUserId(userId);
  const payload = toDbPayload(input);

  const { data, error } = await client
    .from("transactions")
    .insert({
      user_id: uid,
      ...payload,
    })
    .select("*")
    .single();

  if (error) {
    throw new Error(formatTransactionError(error));
  }

  return mapTransactionRow(data);
}

/** Updates a validated transaction owned by the signed-in user. */
export async function updateUserTransaction(
  userId: string,
  id: string,
  input: TransactionInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<Transaction> {
  const uid = assertUserId(userId);
  const txId = assertTransactionId(id);
  const payload = toDbPayload(input);

  const { data, error } = await client
    .from("transactions")
    .update(payload)
    .eq("id", txId)
    .eq("user_id", uid)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(formatTransactionError(error));
  }

  if (!data) {
    throw new Error("Transaction not found or you do not have permission to edit it.");
  }

  return mapTransactionRow(data);
}

/** Deletes a transaction owned by the signed-in user. */
export async function deleteUserTransaction(
  userId: string,
  id: string,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<void> {
  const uid = assertUserId(userId);
  const txId = assertTransactionId(id);

  const { data, error } = await client
    .from("transactions")
    .delete()
    .eq("id", txId)
    .eq("user_id", uid)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatTransactionError(error));
  }

  if (!data) {
    throw new Error("Transaction not found or you do not have permission to delete it.");
  }
}
