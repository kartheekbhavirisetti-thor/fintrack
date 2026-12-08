import { describe, expect, it } from "vitest";

import { buildStatementStoragePath, readSupabaseConfig, STATEMENTS_BUCKET } from "@/lib/supabase";

describe("Supabase configuration validation", () => {
  it("accepts a valid HTTPS Supabase URL and anon key", () => {
    const result = readSupabaseConfig({
      VITE_SUPABASE_URL: "https://abcd1234.supabase.co/",
      VITE_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test",
    });

    expect(result).toEqual({
      configured: true,
      url: "https://abcd1234.supabase.co",
      anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test",
    });
  });

  it("allows localhost HTTP URLs for local Supabase CLI development", () => {
    const result = readSupabaseConfig({
      VITE_SUPABASE_URL: "http://127.0.0.1:54321",
      VITE_SUPABASE_ANON_KEY: "local-anon-key",
    });

    expect(result.configured).toBe(true);
  });

  it("rejects missing or placeholder environment values", () => {
    expect(readSupabaseConfig({}).configured).toBe(false);
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: "https://your-project-ref.supabase.co",
        VITE_SUPABASE_ANON_KEY: "valid-key",
      }).configured,
    ).toBe(false);
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: "https://abcd1234.supabase.co",
        VITE_SUPABASE_ANON_KEY: "your-supabase-publishable-anon-key",
      }).configured,
    ).toBe(false);
  });

  it("rejects insecure non-localhost HTTP URLs and malformed URLs", () => {
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: "http://example.supabase.co",
        VITE_SUPABASE_ANON_KEY: "anon-key",
      }).configured,
    ).toBe(false);
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: "not-a-url",
        VITE_SUPABASE_ANON_KEY: "anon-key",
      }).configured,
    ).toBe(false);
  });
});

describe("Private statements storage paths", () => {
  it("uses the private statements bucket name", () => {
    expect(STATEMENTS_BUCKET).toBe("statements");
  });

  it("scopes paths under the user ID folder and sanitizes filenames", () => {
    const path = buildStatementStoragePath(
      "user-123",
      "imp-456",
      "../../HDFC Statement (Nov 2026).xlsx",
    );
    expect(path).toBe("user-123/imp-456_HDFC_Statement__Nov_2026_.xlsx");
    expect(path.startsWith("user-123/")).toBe(true);
    expect(path).not.toContain("..");
  });

  it("rejects unsafe userId or importId segments", () => {
    expect(() => buildStatementStoragePath("../other", "imp-1", "a.csv")).toThrow();
    expect(() => buildStatementStoragePath("user-1", "a/b", "a.csv")).toThrow();
  });

  it("preserves validated lowercase extensions when truncating long filenames", () => {
    const longName = `${"HDFC_Monthly_Statement_2026_".repeat(8)}Final.PDF`;
    const path = buildStatementStoragePath("user-123", "imp-456", longName);
    const filePart = path.split("_").slice(1).join("_");

    expect(path.startsWith("user-123/imp-456_")).toBe(true);
    expect(path.endsWith(".pdf")).toBe(true);
    expect(filePart.length).toBeLessThanOrEqual(120);
    expect(path).not.toContain("..");

    const dotOnly = buildStatementStoragePath("user-123", "imp-456", ".pdf");
    expect(dotOnly).toBe("user-123/imp-456_statement.pdf");
  });
});
