import type { User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  AUTH_CALLBACK_PATH,
  buildAuthCallbackUrl,
  formatAuthError,
  getAuthRedirectOrigin,
  getUserDisplayName,
  getUserInitials,
  parseAuthCallbackParams,
  sanitizeRedirectPath,
  validateForgotPassword,
  validateLogin,
  validateRegister,
} from "@/lib/auth";
import type { ProfileRow } from "@/lib/database.types";

describe("auth form validation", () => {
  it("validates login credentials", () => {
    expect(validateLogin({ email: "alex@example.com", password: "secret" }).ok).toBe(true);

    const invalid = validateLogin({ email: "not-an-email", password: "" });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(Object.keys(invalid.errors).sort()).toEqual(["email", "password"]);
    }
  });

  it("validates registration fields including password confirmation", () => {
    const valid = validateRegister({
      fullName: "Alex Johnson",
      email: "alex@example.com",
      password: "Password123!",
      confirmPassword: "Password123!",
    });
    expect(valid.ok).toBe(true);

    const mismatch = validateRegister({
      fullName: "A",
      email: "bad",
      password: "short",
      confirmPassword: "different",
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(Object.keys(mismatch.errors).sort()).toEqual([
        "confirmPassword",
        "email",
        "fullName",
        "password",
      ]);
    }
  });

  it("validates forgot password email", () => {
    expect(validateForgotPassword({ email: "alex@example.com" }).ok).toBe(true);
    expect(validateForgotPassword({ email: "" }).ok).toBe(false);
  });
});

describe("dynamic email redirect and callback helpers", () => {
  it("builds callback URL dynamically from the live browser origin", () => {
    expect(
      buildAuthCallbackUrl({
        windowOrigin: "https://fintrack.example.app",
        configuredAppUrl: "https://fallback.example.app",
      }),
    ).toBe(`https://fintrack.example.app${AUTH_CALLBACK_PATH}`);
  });

  it("falls back to configuredAppUrl when browser origin is unavailable", () => {
    expect(
      getAuthRedirectOrigin({
        windowOrigin: undefined,
        configuredAppUrl: "https://preview.fintrack.app/dashboard",
      }),
    ).toBe("https://preview.fintrack.app");

    expect(
      buildAuthCallbackUrl({
        windowOrigin: "null",
        configuredAppUrl: "https://preview.fintrack.app/",
      }),
    ).toBe("https://preview.fintrack.app/auth/callback");
  });

  it("never falls back to a hardcoded localhost URL when no valid origin is provided", () => {
    expect(
      buildAuthCallbackUrl({
        windowOrigin: undefined,
        configuredAppUrl: undefined,
      }),
    ).toBeUndefined();

    expect(
      getAuthRedirectOrigin({
        windowOrigin: "javascript:alert(1)",
        configuredAppUrl: "not-a-url",
      }),
    ).toBeUndefined();
  });

  it("parses PKCE codes, token_hash OTP params, implicit hash tokens, and callback errors", () => {
    expect(parseAuthCallbackParams("?code=abc123", "")).toEqual({
      code: "abc123",
      tokenHash: null,
      type: null,
      hasImplicitTokens: false,
      errorMessage: null,
    });

    expect(parseAuthCallbackParams("?token_hash=tok_999&type=signup", "")).toEqual({
      code: null,
      tokenHash: "tok_999",
      type: "signup",
      hasImplicitTokens: false,
      errorMessage: null,
    });

    expect(parseAuthCallbackParams("", "#access_token=jwt&refresh_token=ref")).toEqual({
      code: null,
      tokenHash: null,
      type: null,
      hasImplicitTokens: true,
      errorMessage: null,
    });

    const errored = parseAuthCallbackParams(
      "",
      "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    );
    expect(errored.errorMessage).toContain("expired");
  });
});

describe("redirect path sanitization", () => {
  it("allows safe internal app routes with query parameters", () => {
    expect(sanitizeRedirectPath("/transactions?type=expense")).toBe("/transactions?type=expense");
    expect(sanitizeRedirectPath("/budgets")).toBe("/budgets");
  });

  it("blocks open redirects, protocol-relative URLs, and auth loops", () => {
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBeUndefined();
    expect(sanitizeRedirectPath("//evil.example")).toBeUndefined();
    expect(sanitizeRedirectPath("/\\evil.example")).toBeUndefined();
    expect(sanitizeRedirectPath("/login")).toBeUndefined();
    expect(sanitizeRedirectPath("/register")).toBeUndefined();
    expect(sanitizeRedirectPath("/forgot-password")).toBeUndefined();
    expect(sanitizeRedirectPath("/auth/callback")).toBeUndefined();
    expect(sanitizeRedirectPath("/")).toBeUndefined();
  });
});

describe("user display name, initials, and error formatting", () => {
  const mockUser = {
    id: "user-1",
    email: "alex.johnson@example.com",
    user_metadata: { full_name: "Alex Metadata" },
  } as unknown as User;

  const mockProfile: ProfileRow = {
    id: "user-1",
    full_name: "Alex Johnson",
    currency: "INR",
    theme: "light",
    opening_balance: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };

  it("prefers profile full_name, then metadata, then email prefix", () => {
    expect(getUserDisplayName(mockUser, mockProfile)).toBe("Alex Johnson");
    expect(getUserDisplayName(mockUser, null)).toBe("Alex Metadata");
    expect(getUserDisplayName({ ...mockUser, user_metadata: {} } as User, null)).toBe(
      "alex.johnson",
    );
  });

  it("derives up to two uppercase initials", () => {
    expect(getUserInitials("Alex Johnson", "alex@example.com")).toBe("AJ");
    expect(getUserInitials("Alex", "alex@example.com")).toBe("AL");
    expect(getUserInitials("", "alex@example.com")).toBe("AL");
  });

  it("translates Supabase Auth errors into readable user copy", () => {
    expect(formatAuthError(new Error("Invalid login credentials"))).toContain(
      "Incorrect email or password",
    );
    expect(formatAuthError(new Error("Email not confirmed"))).toContain("confirm your email");
    expect(formatAuthError(new Error("User already registered"))).toContain("already exists");
    expect(formatAuthError(new Error("Email link is invalid or has expired"))).toContain("expired");
  });
});
