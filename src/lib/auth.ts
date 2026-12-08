import type { User } from "@supabase/supabase-js";
import { z } from "zod";

import { isNativePlatform, NATIVE_AUTH_CALLBACK_URL } from "@/lib/capacitor";
import type { ProfileRow } from "@/lib/database.types";
import { AUTH_PATHS } from "@/lib/navigation";

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your email address").email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Enter your full name (at least 2 characters)")
      .max(120, "Keep your name under 120 characters"),
    email: z
      .string()
      .trim()
      .min(1, "Enter your email address")
      .email("Enter a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must be 128 characters or fewer"),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, "Enter your email address").email("Enter a valid email address"),
});

export const updatePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(128, "Password must be 128 characters or fewer"),
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "New passwords do not match",
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from your current password",
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>;

export type AuthValidationResult<T extends Record<string, unknown>> =
  { ok: true; data: T } | { ok: false; errors: Partial<Record<keyof T, string>> };

function runSchema<T extends Record<string, unknown>>(
  schema: z.ZodType<T>,
  input: unknown,
): AuthValidationResult<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: Partial<Record<keyof T, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in errors)) {
      errors[field as keyof T] = issue.message;
    }
  }
  return { ok: false, errors };
}

export function validateLogin(input: unknown): AuthValidationResult<LoginInput> {
  return runSchema(loginSchema, input);
}

export function validateRegister(input: unknown): AuthValidationResult<RegisterInput> {
  return runSchema(registerSchema, input);
}

export function validateForgotPassword(input: unknown): AuthValidationResult<ForgotPasswordInput> {
  return runSchema(forgotPasswordSchema, input);
}

export function validateUpdatePassword(input: unknown): AuthValidationResult<UpdatePasswordInput> {
  return runSchema(updatePasswordSchema, input);
}

export const AUTH_CALLBACK_PATH = "/auth/callback";

const EMAIL_OTP_TYPES = ["signup", "email", "recovery", "magiclink", "email_change"] as const;
export type EmailOtpType = (typeof EMAIL_OTP_TYPES)[number];

export function isEmailOtpType(value: unknown): value is EmailOtpType {
  return typeof value === "string" && (EMAIL_OTP_TYPES as readonly string[]).includes(value);
}

function parseHttpOrigin(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === "null") return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

/**
 * Resolves the application origin dynamically for Supabase emailRedirectTo / redirectTo.
 * Prefers the live browser window.location.origin, with an optional explicit VITE_APP_URL
 * fallback for non-browser contexts. Never hardcodes localhost URLs.
 */
export function getAuthRedirectOrigin(options?: {
  windowOrigin?: string | undefined;
  configuredAppUrl?: string | undefined;
}): string | undefined {
  const browserOrigin =
    options && "windowOrigin" in options
      ? options.windowOrigin
      : typeof window !== "undefined"
        ? window.location.origin
        : undefined;

  const liveOrigin = parseHttpOrigin(browserOrigin);
  if (liveOrigin) return liveOrigin;

  const envUrl =
    options && "configuredAppUrl" in options
      ? options.configuredAppUrl
      : import.meta.env.VITE_APP_URL;

  return parseHttpOrigin(envUrl);
}

/**
 * Builds the full dynamic callback URL for Supabase email links.
 * Uses `fintrack://auth/callback` on native Capacitor Android/iOS and `{origin}/auth/callback` on web.
 */
export function buildAuthCallbackUrl(options?: {
  windowOrigin?: string | undefined;
  configuredAppUrl?: string | undefined;
  isNative?: boolean | undefined;
}): string | undefined {
  const native = options && "isNative" in options ? Boolean(options.isNative) : isNativePlatform();
  if (native) {
    return NATIVE_AUTH_CALLBACK_URL;
  }
  const origin = getAuthRedirectOrigin(options);
  return origin ? `${origin}${AUTH_CALLBACK_PATH}` : undefined;
}

export interface AuthCallbackParams {
  code: string | null;
  tokenHash: string | null;
  type: EmailOtpType | null;
  hasImplicitTokens: boolean;
  errorMessage: string | null;
}

/** Extracts access_token and refresh_token from a URL hash fragment if both are present. */
export function extractImplicitSessionTokens(
  hash: string,
): { accessToken: string; refreshToken: string } | null {
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const accessToken = hashParams.get("access_token")?.trim() ?? "";
  const refreshToken = hashParams.get("refresh_token")?.trim() ?? "";
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

/** Extracts verification parameters and errors from both URL search and hash fragments. */
export function parseAuthCallbackParams(search: string, hash: string): AuthCallbackParams {
  const queryParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);

  const rawError =
    queryParams.get("error_description") ??
    hashParams.get("error_description") ??
    queryParams.get("error") ??
    hashParams.get("error");

  const code = queryParams.get("code");
  const tokenHash = queryParams.get("token_hash") ?? hashParams.get("token_hash");
  const rawType = queryParams.get("type") ?? hashParams.get("type");
  const type = isEmailOtpType(rawType) ? rawType : null;
  const hasImplicitTokens =
    Boolean(hashParams.get("access_token")) || Boolean(hashParams.get("refresh_token"));

  return {
    code,
    tokenHash,
    type,
    hasImplicitTokens,
    errorMessage: rawError ? formatAuthError(new Error(rawError)) : null,
  };
}

/**
 * Restricts post-login redirect targets to safe same-origin relative app paths.
 * Blocks protocol-relative URLs, external URLs, control characters, and auth loops.
 */
export function sanitizeRedirectPath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return undefined;
  }
  if (/[\r\n\t]/.test(trimmed)) return undefined;
  const pathname = trimmed.split(/[?#]/)[0]?.replace(/\/$/, "") || "/";
  if (pathname === "/" || AUTH_PATHS.includes(pathname)) return undefined;
  return trimmed;
}

/** Resolves the user's display name from their profile, auth metadata, or email address. */
export function getUserDisplayName(user: User | null, profile: ProfileRow | null): string {
  const fromProfile = profile?.full_name.trim();
  if (fromProfile) return fromProfile;

  const meta = user?.user_metadata as Record<string, unknown> | undefined;
  const rawMetaName = meta?.["full_name"];
  if (typeof rawMetaName === "string" && rawMetaName.trim()) {
    return rawMetaName.trim();
  }

  const emailPrefix = user?.email?.split("@")[0]?.trim();
  if (emailPrefix) return emailPrefix;

  return "FinTrack User";
}

/** Computes up to two uppercase initials for the user avatar badge. */
export function getUserInitials(displayName: string, email?: string | null): string {
  const words = displayName
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);

  if (words.length >= 2) {
    const first = words[0]?.[0] ?? "";
    const last = words[words.length - 1]?.[0] ?? "";
    return `${first}${last}`.toUpperCase();
  }

  if (words.length === 1 && words[0]) {
    return words[0].slice(0, 2).toUpperCase();
  }

  const fallback = email?.trim().slice(0, 2);
  return fallback ? fallback.toUpperCase() : "FT";
}

/** Maps Supabase Auth errors into clear, readable messages for end users. */
export function formatAuthError(error: unknown): string {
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

  if (!raw) return "Something went wrong. Please try again.";
  if (normalized.includes("invalid login credentials")) {
    return "Incorrect email or password. Please check your credentials and try again.";
  }
  if (normalized.includes("email not confirmed")) {
    return "Please confirm your email address using the link we sent before signing in.";
  }
  if (normalized.includes("user already registered") || normalized.includes("already exists")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (normalized.includes("password should be at least")) {
    return "Password must be at least 8 characters long.";
  }
  if (
    normalized.includes("different from the old password") ||
    normalized.includes("same password")
  ) {
    return "New password must be different from your current password.";
  }
  if (
    normalized.includes("otp_expired") ||
    normalized.includes("expired") ||
    normalized.includes("invalid or has expired")
  ) {
    return "This verification link has expired or was already used. Please sign in or request a new email.";
  }
  if (normalized.includes("code verifier") || normalized.includes("flow state")) {
    return "We could not finish automatic sign-in in this browser. Please try signing in with your email and password.";
  }
  if (normalized.includes("rate limit") || normalized.includes("too many requests")) {
    return "Too many attempts right now. Please wait a moment and try again.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "Unable to reach the authentication service. Check your connection and try again.";
  }

  return raw;
}
