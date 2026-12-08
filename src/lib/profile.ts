import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database, ProfileRow, ThemePreference } from "@/lib/database.types";
import { CURRENCY_CODES, type CurrencyCode } from "@/lib/finance";
import { getSupabaseClient } from "@/lib/supabase";

export const THEME_OPTIONS = ["light", "dark", "system"] as const;

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_OPTIONS as readonly string[]).includes(value);
}

export const profileFullNameSchema = z
  .string()
  .trim()
  .min(2, "Enter your full name (at least 2 characters)")
  .max(120, "Keep your name under 120 characters");

export const profileUpdateSchema = z
  .object({
    fullName: profileFullNameSchema.optional(),
    currency: z.enum(CURRENCY_CODES, { error: "Choose a supported currency" }).optional(),
    theme: z.enum(THEME_OPTIONS, { error: "Choose a valid theme preference" }).optional(),
  })
  .refine(
    (value) =>
      value.fullName !== undefined || value.currency !== undefined || value.theme !== undefined,
    {
      message: "Provide at least one profile setting to update.",
    },
  );

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type ProfileUpdateField = "fullName" | "currency" | "theme";

export type ProfileValidationResult =
  | { ok: true; data: ProfileUpdateInput }
  | { ok: false; errors: Partial<Record<ProfileUpdateField, string>>; formError?: string };

export function validateProfileUpdate(input: unknown): ProfileValidationResult {
  const parsed = profileUpdateSchema.safeParse(input);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }

  const errors: Partial<Record<ProfileUpdateField, string>> = {};
  let formError: string | undefined;

  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if ((field === "fullName" || field === "currency" || field === "theme") && !(field in errors)) {
      errors[field] = issue.message;
    } else if (!formError) {
      formError = issue.message;
    }
  }

  return { ok: false, errors, ...(formError ? { formError } : {}) };
}

/** Translates Supabase/PostgreSQL profile errors into clear, safe user-facing messages. */
export function formatProfileError(error: unknown): string {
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

  if (!raw) return "Something went wrong while updating your profile. Please try again.";
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "You do not have permission to update this profile. Please sign in again.";
  }
  if (normalized.includes("jwt expired") || normalized.includes("not authenticated")) {
    return "Your session has expired. Please sign in again.";
  }
  if (normalized.includes("check constraint")) {
    return "One of the profile values is outside the allowed options. Please review and try again.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Unable to reach the server right now. Check your connection and try again.";
  }

  return raw;
}

function assertUserId(userId: string): string {
  const trimmed = userId.trim();
  if (!trimmed) {
    throw new Error("You must be signed in to update your profile.");
  }
  return trimmed;
}

export interface ProfileUpdatePayload {
  full_name?: string;
  currency?: CurrencyCode;
  theme?: ThemePreference;
}

/**
 * Updates the signed-in user's row in public.profiles with strict user-id scoping
 * and Zod validation against the PostgreSQL check constraints.
 */
export async function updateUserProfile(
  userId: string,
  input: ProfileUpdateInput,
  client: SupabaseClient<Database> = getSupabaseClient(),
): Promise<ProfileRow> {
  const uid = assertUserId(userId);
  const validated = validateProfileUpdate(input);
  if (!validated.ok) {
    const firstError =
      Object.values(validated.errors)[0] ??
      validated.formError ??
      "Please check your profile details.";
    throw new Error(firstError);
  }

  const payload: ProfileUpdatePayload = {};
  if (validated.data.fullName !== undefined) {
    payload.full_name = validated.data.fullName;
  }
  if (validated.data.currency !== undefined) {
    payload.currency = validated.data.currency;
  }
  if (validated.data.theme !== undefined) {
    payload.theme = validated.data.theme;
  }

  const { data, error } = await client
    .from("profiles")
    .update(payload)
    .eq("id", uid)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(formatProfileError(error));
  }

  if (!data) {
    throw new Error("Profile not found or you do not have permission to update it.");
  }

  return data;
}
