import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/database.types";

/** Private Supabase Storage bucket for uploaded bank statements. */
export const STATEMENTS_BUCKET = "statements";

const PLACEHOLDER_URL = "https://your-project-ref.supabase.co";
const PLACEHOLDER_ANON_KEY = "your-supabase-publishable-anon-key";

export interface SupabaseEnvInput {
  VITE_SUPABASE_URL?: string | undefined;
  VITE_SUPABASE_ANON_KEY?: string | undefined;
}

export type SupabaseConfigResult =
  { configured: true; url: string; anonKey: string } | { configured: false; reason: string };

/**
 * Validates public Supabase environment variables without throwing during module load.
 * Rejects missing values, placeholder values copied verbatim from .env.example, and invalid URLs.
 */
export function readSupabaseConfig(env: SupabaseEnvInput): SupabaseConfigResult {
  const url = env.VITE_SUPABASE_URL?.trim() ?? "";
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";

  if (!url || url === PLACEHOLDER_URL) {
    return {
      configured: false,
      reason: "VITE_SUPABASE_URL is not configured.",
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return {
      configured: false,
      reason: "VITE_SUPABASE_URL must be a valid URL.",
    };
  }

  const isLocalHttp =
    parsedUrl.protocol === "http:" &&
    (parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1");

  if (parsedUrl.protocol !== "https:" && !isLocalHttp) {
    return {
      configured: false,
      reason: "VITE_SUPABASE_URL must use https:// (or http://localhost for local development).",
    };
  }

  if (!anonKey || anonKey === PLACEHOLDER_ANON_KEY) {
    return {
      configured: false,
      reason: "VITE_SUPABASE_ANON_KEY is not configured.",
    };
  }

  return { configured: true, url: parsedUrl.origin, anonKey };
}

/**
 * Builds an RLS-compliant private storage object path: `{userId}/{importId}_{safeFilename}`.
 * Strips path separators and traversal segments so objects always stay inside the user's folder.
 */
export function buildStatementStoragePath(
  userId: string,
  importId: string,
  fileName: string,
): string {
  const cleanUserId = userId.trim();
  const cleanImportId = importId.trim();
  if (!cleanUserId || cleanUserId.includes("/") || cleanUserId.includes("..")) {
    throw new Error("Invalid userId for storage path.");
  }
  if (!cleanImportId || cleanImportId.includes("/") || cleanImportId.includes("..")) {
    throw new Error("Invalid importId for storage path.");
  }

  const baseName = fileName.split(/[\\/]/).pop()?.trim() ?? "statement";
  const extMatch = /\.([a-zA-Z0-9]{1,10})$/.exec(baseName);
  const ext = extMatch ? `.${extMatch[1]!.toLowerCase()}` : "";
  const rawStem = extMatch ? baseName.slice(0, extMatch.index) : baseName;

  const sanitizedStem = rawStem
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._]+/, "")
    .replace(/\.+$/, "");

  const maxStemLength = Math.max(1, 120 - ext.length);
  const finalStem =
    (sanitizedStem || "statement").slice(0, maxStemLength).replace(/\.+$/, "") || "statement";

  return `${cleanUserId}/${cleanImportId}_${finalStem}${ext}`;
}

const config = readSupabaseConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
});

export const isSupabaseConfigured = config.configured;
export const supabaseConfigError = config.configured ? null : config.reason;

let cachedClient: SupabaseClient<Database> | null = null;

function createBrowserSafeClient(url: string, anonKey: string): SupabaseClient<Database> {
  const isBrowser = typeof window !== "undefined";
  return createClient<Database>(url, anonKey, {
    auth: {
      autoRefreshToken: isBrowser,
      persistSession: isBrowser,
      detectSessionInUrl: isBrowser,
    },
  });
}

/** Nullable Supabase client instance for safe optional checks before credentials are set. */
export const supabase: SupabaseClient<Database> | null = config.configured
  ? (cachedClient = createBrowserSafeClient(config.url, config.anonKey))
  : null;

/**
 * Returns the configured typed Supabase client or throws an actionable error
 * if `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are missing.
 */
export function getSupabaseClient(): SupabaseClient<Database> {
  if (cachedClient) return cachedClient;
  if (!config.configured) {
    throw new Error(
      `Supabase is not configured (${config.reason}) Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.`,
    );
  }
  cachedClient = createBrowserSafeClient(config.url, config.anonKey);
  return cachedClient;
}
