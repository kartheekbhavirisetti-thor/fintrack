import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Papa from "papaparse";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Database, ProfileRow, TransactionRow } from "@/lib/database.types";
import type { Transaction } from "@/lib/finance";

// Controllable router & Supabase test state (hoisted for vi.mock factories)
const testEnv = vi.hoisted(() => {
  const mockNavigate = vi.fn().mockResolvedValue(undefined);
  let mockSearch: Record<string, unknown> = {};
  let session: Session | null = null;
  let profileRow: ProfileRow | null = null;
  let transactionRows: TransactionRow[] = [];
  let transactionsError: { message: string } | null = null;
  let transactionsPending = false;
  let profileUpdateError: { message: string } | null = null;
  let reauthError: { message: string } | null = null;
  let updateUserError: { message: string } | null = null;
  let signOutError: { message: string } | null = null;
  let lastProfileUpdatePayload: Record<string, unknown> | null = null;
  let lastProfileUpdateUserId: string | null = null;

  const signInWithPassword = vi.fn(async ({ email }: { email: string; password: string }) => {
    if (reauthError) {
      return { data: { session: null, user: null }, error: reauthError };
    }
    return {
      data: {
        session:
          session ??
          ({
            access_token: "token",
            refresh_token: "refresh",
            expires_in: 3600,
            token_type: "bearer",
            user: { id: "user-123", email } as User,
          } as Session),
        user: session?.user ?? ({ id: "user-123", email } as User),
      },
      error: null,
    };
  });

  const updateUser = vi.fn(async () => {
    if (updateUserError) {
      return { data: { user: null }, error: updateUserError };
    }
    return { data: { user: session?.user ?? null }, error: null };
  });

  const signOut = vi.fn(async () => {
    if (signOutError) return { error: signOutError };
    session = null;
    return { error: null };
  });

  const getSession = vi.fn(async () => ({
    data: { session },
    error: null,
  }));

  const onAuthStateChange = vi.fn(() => ({
    data: {
      subscription: {
        unsubscribe: vi.fn(),
      },
    },
  }));

  const from = vi.fn((table: string) => {
    if (table === "profiles") {
      return {
        select: () => ({
          eq: (_col: string, uid: string) => ({
            maybeSingle: async () => ({
              data: profileRow && profileRow.id === uid ? { ...profileRow } : null,
              error: null,
            }),
          }),
        }),
        update: (payload: Record<string, unknown>) => ({
          eq: (_col: string, uid: string) => ({
            select: () => ({
              maybeSingle: async () => {
                lastProfileUpdatePayload = payload;
                lastProfileUpdateUserId = uid;
                if (profileUpdateError) {
                  return { data: null, error: profileUpdateError };
                }
                if (!profileRow || profileRow.id !== uid) {
                  return { data: null, error: null };
                }
                profileRow = {
                  ...profileRow,
                  ...payload,
                  updated_at: "2026-12-07T12:00:00Z",
                } as ProfileRow;
                return { data: { ...profileRow }, error: null };
              },
            }),
          }),
        }),
      };
    }

    if (table === "transactions") {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              order: () => {
                if (transactionsPending) {
                  return new Promise(() => {
                    // Intentionally unresolved to exercise loading state
                  });
                }
                if (transactionsError) {
                  return Promise.resolve({ data: null, error: transactionsError });
                }
                return Promise.resolve({ data: [...transactionRows], error: null });
              },
            }),
          }),
        }),
      };
    }

    // Budgets & goals return empty arrays cleanly for AppProviders
    return {
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
    };
  });

  const mockSupabase = {
    auth: {
      getSession,
      onAuthStateChange,
      signInWithPassword,
      updateUser,
      signOut,
    },
    from,
  };

  return {
    mockNavigate,
    mockSupabase,
    signInWithPassword,
    updateUser,
    signOut,
    from,
    getMockSearch: () => mockSearch,
    setMockSearch: (next: Record<string, unknown>) => {
      mockSearch = next;
    },
    getSessionState: () => session,
    setSessionState: (next: Session | null) => {
      session = next;
    },
    getProfileRow: () => profileRow,
    setProfileRow: (next: ProfileRow | null) => {
      profileRow = next;
    },
    setTransactionRows: (rows: TransactionRow[]) => {
      transactionRows = rows;
    },
    setTransactionsError: (err: { message: string } | null) => {
      transactionsError = err;
    },
    setTransactionsPending: (pending: boolean) => {
      transactionsPending = pending;
    },
    setProfileUpdateError: (err: { message: string } | null) => {
      profileUpdateError = err;
    },
    setReauthError: (err: { message: string } | null) => {
      reauthError = err;
    },
    setUpdateUserError: (err: { message: string } | null) => {
      updateUserError = err;
    },
    setSignOutError: (err: { message: string } | null) => {
      signOutError = err;
    },
    getLastProfileUpdate: () => ({
      payload: lastProfileUpdatePayload,
      userId: lastProfileUpdateUserId,
    }),
    reset: () => {
      mockNavigate.mockClear();
      signInWithPassword.mockClear();
      updateUser.mockClear();
      signOut.mockClear();
      from.mockClear();
      mockSearch = {};
      session = null;
      profileRow = null;
      transactionRows = [];
      transactionsError = null;
      transactionsPending = false;
      profileUpdateError = null;
      reauthError = null;
      updateUserError = null;
      signOutError = null;
      lastProfileUpdatePayload = null;
      lastProfileUpdateUserId = null;
    },
  };
});

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabaseConfigError: null,
  supabase: testEnv.mockSupabase,
  getSupabaseClient: () => testEnv.mockSupabase,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType; validateSearch?: unknown }) => ({
    options,
    useSearch: () => testEnv.getMockSearch(),
    useNavigate: () => testEnv.mockNavigate,
  }),
  useNavigate: () => testEnv.mockNavigate,
  Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  ClientOnly: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// Stub ResizeObserver for Recharts ResponsiveContainer in jsdom
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

import { AuthProvider } from "@/components/auth-provider";
import { AppProviders, usePreferences } from "@/components/providers";
import { formatAuthError, validateUpdatePassword } from "@/lib/auth";
import { formatProfileError, updateUserProfile, validateProfileUpdate } from "@/lib/profile";
import {
  buildCategoryReport,
  buildFinancialReport,
  buildMonthlyReport,
  buildReportCsv,
  buildReportFilename,
  sanitizeCsvCell,
} from "@/lib/reports";
import { Route as ReportsRoute } from "@/routes/reports";
import { Route as SettingsRoute } from "@/routes/settings";

const ReportsPage = ReportsRoute.options.component as ComponentType;
const SettingsPage = SettingsRoute.options.component as ComponentType;

function makeSession(overrides: Partial<User> = {}): Session {
  const user = {
    id: "user-123",
    email: "alex@fintrack.example",
    email_confirmed_at: "2026-01-15T10:00:00Z",
    created_at: "2026-01-15T10:00:00Z",
    user_metadata: { full_name: "Alex Sharma" },
    app_metadata: {},
    aud: "authenticated",
    ...overrides,
  } as User;

  return {
    access_token: "test-token",
    refresh_token: "test-refresh",
    expires_in: 3600,
    token_type: "bearer",
    user,
  } as Session;
}

function makeProfileRow(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: "user-123",
    full_name: "Alex Sharma",
    currency: "INR",
    theme: "light",
    opening_balance: 0,
    created_at: "2026-01-15T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

function makeTxRow(overrides: Partial<TransactionRow> = {}): TransactionRow {
  return {
    id: "tx-1",
    user_id: "user-123",
    description: "Monthly Salary",
    amount: 50000,
    currency: "INR",
    type: "income",
    category: "Salary",
    date: "2026-11-05",
    payment_method: "Bank Transfer",
    status: "Completed",
    notes: "",
    import_id: null,
    created_at: "2026-11-05T08:00:00Z",
    updated_at: "2026-11-05T08:00:00Z",
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-1",
    description: "Groceries",
    amount: 1500,
    currency: "INR",
    type: "expense",
    category: "Food",
    date: "2026-11-10",
    paymentMethod: "UPI",
    status: "Completed",
    notes: "",
    unsaved: false,
    ...overrides,
  };
}

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppProviders>{ui}</AppProviders>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  testEnv.reset();
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/* ========================================================================== */
/* 1. Profile update & validation                                             */
/* ========================================================================== */

describe("Profile validation and Supabase update service", () => {
  it("validates full name length, currency codes, theme options, and empty payloads", () => {
    expect(validateProfileUpdate({ fullName: "A" })).toEqual({
      ok: false,
      errors: { fullName: "Enter your full name (at least 2 characters)" },
    });

    expect(validateProfileUpdate({ fullName: "x".repeat(121) })).toEqual({
      ok: false,
      errors: { fullName: "Keep your name under 120 characters" },
    });

    expect(validateProfileUpdate({ currency: "BTC" })).toEqual({
      ok: false,
      errors: { currency: "Choose a supported currency" },
    });

    expect(validateProfileUpdate({ theme: "sepia" })).toEqual({
      ok: false,
      errors: { theme: "Choose a valid theme preference" },
    });

    expect(validateProfileUpdate({})).toEqual({
      ok: false,
      errors: {},
      formError: "Provide at least one profile setting to update.",
    });

    expect(
      validateProfileUpdate({ fullName: "  Priya Nair  ", currency: "USD", theme: "dark" }),
    ).toEqual({
      ok: true,
      data: { fullName: "Priya Nair", currency: "USD", theme: "dark" },
    });
  });

  it("updates public.profiles strictly scoped to the signed-in user id", async () => {
    const updatedRow = makeProfileRow({ full_name: "Priya Nair", currency: "EUR", theme: "dark" });
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: updatedRow, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });
    const mockClient = { from } as unknown as SupabaseClient<Database>;

    const result = await updateUserProfile(
      "user-123",
      { fullName: "  Priya Nair  ", currency: "EUR", theme: "dark" },
      mockClient,
    );

    expect(from).toHaveBeenCalledWith("profiles");
    expect(update).toHaveBeenCalledWith({
      full_name: "Priya Nair",
      currency: "EUR",
      theme: "dark",
    });
    expect(eq).toHaveBeenCalledWith("id", "user-123");
    expect(result.full_name).toBe("Priya Nair");
    expect(result.currency).toBe("EUR");

    await expect(
      updateUserProfile("user-999", { fullName: "Other User" }, mockClient),
    ).rejects.toThrow(/profile not found|permission/i);
  });

  it("rejects blank userId and formats RLS / network errors safely", async () => {
    await expect(updateUserProfile("   ", { fullName: "Alex" })).rejects.toThrow(
      /must be signed in/i,
    );
    expect(formatProfileError(new Error("new row violates row-level security policy"))).toMatch(
      /do not have permission/i,
    );
    expect(formatProfileError(new Error("Failed to fetch"))).toMatch(/check your connection/i);
  });
});

/* ========================================================================== */
/* 2 & 3. Currency/theme persistence after refresh & failure rollback         */
/* ========================================================================== */

describe("Preferences persistence and failure rollback", () => {
  function PreferenceProbe() {
    const { currency, theme, setCurrency, setTheme, preferenceError } = usePreferences();
    return (
      <div>
        <span data-testid="pref-currency">{currency}</span>
        <span data-testid="pref-theme">{theme}</span>
        {preferenceError && <span data-testid="pref-error">{preferenceError}</span>}
        <button type="button" onClick={() => void setCurrency("USD").catch(() => {})}>
          Set USD
        </button>
        <button type="button" onClick={() => void setTheme("dark").catch(() => {})}>
          Set Dark
        </button>
      </div>
    );
  }

  it("persists currency and theme in public.profiles and restores them after a page refresh", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow({ currency: "INR", theme: "light" }));

    const firstRender = renderWithProviders(<PreferenceProbe />);
    await waitFor(() => {
      expect(screen.getByTestId("pref-currency")).toHaveTextContent("INR");
      expect(screen.getByTestId("pref-theme")).toHaveTextContent("light");
    });

    fireEvent.click(screen.getByRole("button", { name: "Set USD" }));
    await waitFor(() => {
      expect(screen.getByTestId("pref-currency")).toHaveTextContent("USD");
    });
    expect(testEnv.getLastProfileUpdate()).toEqual({
      payload: { currency: "USD" },
      userId: "user-123",
    });

    fireEvent.click(screen.getByRole("button", { name: "Set Dark" }));
    await waitFor(() => {
      expect(screen.getByTestId("pref-theme")).toHaveTextContent("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
    expect(testEnv.getLastProfileUpdate()).toEqual({
      payload: { theme: "dark" },
      userId: "user-123",
    });

    // Simulate full browser refresh by unmounting and remounting with persisted DB state
    firstRender.unmount();
    document.documentElement.classList.remove("dark");

    renderWithProviders(<PreferenceProbe />);
    await waitFor(() => {
      expect(screen.getByTestId("pref-currency")).toHaveTextContent("USD");
      expect(screen.getByTestId("pref-theme")).toHaveTextContent("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
  });

  it("rolls back local currency and theme changes when Supabase persistence fails", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow({ currency: "INR", theme: "light" }));
    testEnv.setProfileUpdateError({ message: "Failed to fetch" });

    renderWithProviders(<PreferenceProbe />);
    await waitFor(() => {
      expect(screen.getByTestId("pref-currency")).toHaveTextContent("INR");
      expect(screen.getByTestId("pref-theme")).toHaveTextContent("light");
    });

    fireEvent.click(screen.getByRole("button", { name: "Set USD" }));
    await waitFor(() => {
      expect(screen.getByTestId("pref-error")).toHaveTextContent(/check your connection/i);
    });
    expect(screen.getByTestId("pref-currency")).toHaveTextContent("INR");

    fireEvent.click(screen.getByRole("button", { name: "Set Dark" }));
    await waitFor(() => {
      expect(screen.getByTestId("pref-theme")).toHaveTextContent("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
  });
});

/* ========================================================================== */
/* 4. Password update validation & authentication errors                      */
/* ========================================================================== */

describe("Password update validation and re-authentication", () => {
  it("validates current password, minimum length, mismatch, and unchanged password", () => {
    expect(
      validateUpdatePassword({
        currentPassword: "",
        newPassword: "short",
        confirmPassword: "",
      }),
    ).toEqual({
      ok: false,
      errors: {
        currentPassword: "Enter your current password",
        newPassword: "New password must be at least 8 characters",
        confirmPassword: "Confirm your new password",
      },
    });

    expect(
      validateUpdatePassword({
        currentPassword: "OldPassword123!",
        newPassword: "NewPassword123!",
        confirmPassword: "DifferentPassword!",
      }),
    ).toEqual({
      ok: false,
      errors: { confirmPassword: "New passwords do not match" },
    });

    expect(
      validateUpdatePassword({
        currentPassword: "SamePassword123!",
        newPassword: "SamePassword123!",
        confirmPassword: "SamePassword123!",
      }),
    ).toEqual({
      ok: false,
      errors: { newPassword: "New password must be different from your current password" },
    });

    expect(
      validateUpdatePassword({
        currentPassword: "OldPassword123!",
        newPassword: "NewPassword123!",
        confirmPassword: "NewPassword123!",
      }),
    ).toEqual({
      ok: true,
      data: {
        currentPassword: "OldPassword123!",
        newPassword: "NewPassword123!",
        confirmPassword: "NewPassword123!",
      },
    });

    expect(
      formatAuthError(new Error("New password should be different from the old password.")),
    ).toMatch(/must be different/i);
  });

  it("re-authenticates before updating password and blocks update when current password is wrong", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow());
    testEnv.setReauthError({ message: "Invalid login credentials" });

    renderWithProviders(<SettingsPage />);
    await waitFor(() => {
      expect(screen.getByLabelText("Current password")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "WrongCurrentPass!" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "SuperSecureNewPass1!" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "SuperSecureNewPass1!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/current password is incorrect/i);
    });
    expect(testEnv.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(testEnv.updateUser).not.toHaveBeenCalled();

    // Now allow re-auth to succeed and verify updateUser succeeds and clears inputs
    testEnv.setReauthError(null);
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "ValidCurrentPass1!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/password has been updated/i);
    });
    expect(testEnv.updateUser).toHaveBeenCalledWith({ password: "SuperSecureNewPass1!" });
    expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("New password") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Confirm new password") as HTMLInputElement).value).toBe("");

    // Verify passwords were never logged
    const logged = [...consoleSpy.mock.calls, ...consoleErrorSpy.mock.calls].flat().join(" ");
    expect(logged).not.toContain("WrongCurrentPass!");
    expect(logged).not.toContain("ValidCurrentPass1!");
    expect(logged).not.toContain("SuperSecureNewPass1!");
  });
});

/* ========================================================================== */
/* 5, 6, 7. Monthly calculations, multi-currency isolation, category stats    */
/* ========================================================================== */

describe("Financial report calculations and multi-currency isolation", () => {
  const mixedTransactions: Transaction[] = [
    makeTx({
      id: "inr-inc-oct",
      type: "income",
      category: "Salary",
      amount: 50000,
      currency: "INR",
      date: "2026-10-01",
    }),
    makeTx({
      id: "inr-exp-oct-1",
      type: "expense",
      category: "Food",
      amount: 3000.25,
      currency: "INR",
      date: "2026-10-08",
    }),
    makeTx({
      id: "inr-exp-oct-2",
      type: "expense",
      category: "Food",
      amount: 1999.75,
      currency: "INR",
      date: "2026-10-20",
    }),
    makeTx({
      id: "inr-exp-dec-1",
      type: "expense",
      category: "Housing",
      amount: 15000,
      currency: "INR",
      date: "2026-12-02",
    }),
    makeTx({
      id: "usd-inc-nov",
      type: "income",
      category: "Freelance",
      amount: 2500,
      currency: "USD",
      date: "2026-11-15",
    }),
    makeTx({
      id: "usd-exp-nov",
      type: "expense",
      category: "Shopping",
      amount: 500,
      currency: "USD",
      date: "2026-11-18",
    }),
  ];

  const range = { start: "2026-10-01", end: "2026-12-31" };

  it("calculates monthly income, expenses, net, savings rate, and zero-activity months accurately", () => {
    const monthlyInr = buildMonthlyReport(mixedTransactions, range, "INR");
    expect(monthlyInr).toHaveLength(3);

    expect(monthlyInr[0]).toMatchObject({
      monthKey: "2026-10",
      income: 50000,
      expenses: 5000,
      net: 45000,
      savingsRate: 90,
      incomeCount: 1,
      expenseCount: 2,
      transactionCount: 3,
    });

    // November has only USD transactions, so INR November must remain 0
    expect(monthlyInr[1]).toMatchObject({
      monthKey: "2026-11",
      income: 0,
      expenses: 0,
      net: 0,
      savingsRate: null,
      transactionCount: 0,
    });

    expect(monthlyInr[2]).toMatchObject({
      monthKey: "2026-12",
      income: 0,
      expenses: 15000,
      net: -15000,
      savingsRate: null,
      expenseCount: 1,
      transactionCount: 1,
    });
  });

  it("strictly isolates currencies and never combines INR and USD totals", () => {
    const inrReport = buildFinancialReport(mixedTransactions, range, "INR");
    const usdReport = buildFinancialReport(mixedTransactions, range, "USD");

    expect(inrReport.summary).toEqual({
      income: 50000,
      expenses: 20000,
      net: 30000,
      count: 4,
    });
    expect(usdReport.summary).toEqual({
      income: 2500,
      expenses: 500,
      net: 2000,
      count: 2,
    });
    expect(inrReport.transactions.every((t) => t.currency === "INR")).toBe(true);
    expect(usdReport.transactions.every((t) => t.currency === "USD")).toBe(true);
  });

  it("computes category percentages, transaction counts, averages, and descending order", () => {
    const categories = buildCategoryReport(mixedTransactions, range, "INR");
    expect(categories).toHaveLength(2);
    expect(categories[0]).toMatchObject({
      category: "Housing",
      amount: 15000,
      count: 1,
      share: 75,
      average: 15000,
    });
    expect(categories[1]).toMatchObject({
      category: "Food",
      amount: 5000,
      count: 2,
      share: 25,
      average: 2500,
    });
    expect(categories.reduce((sum, item) => sum + item.share, 0)).toBeCloseTo(100, 6);
  });
});

/* ========================================================================== */
/* 8. CSV escaping and formula-injection protection                           */
/* ========================================================================== */

describe("CSV export escaping and formula-injection protection", () => {
  it("neutralizes spreadsheet formula triggers including leading whitespace and control characters", () => {
    expect(sanitizeCsvCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("-2+3")).toBe("'-2+3");
    expect(sanitizeCsvCell('@HYPERLINK("http://evil.example")')).toBe(
      '\'@HYPERLINK("http://evil.example")',
    );
    expect(sanitizeCsvCell("   =1+1")).toBe("'   =1+1");
    expect(sanitizeCsvCell("\t=1+1")).toBe("'\t=1+1");
    expect(sanitizeCsvCell("\r+1+1")).toBe("'\r+1+1");
    expect(sanitizeCsvCell("Safe\0Text")).toBe("SafeText");
    expect(sanitizeCsvCell("Grocery Shopping")).toBe("Grocery Shopping");
  });

  it("exports RFC-4180 escaped single-currency CSV with formula-injection protection", () => {
    const report = buildFinancialReport(
      [
        makeTx({
          id: "tx-formula",
          description: '=HYPERLINK("https://evil.example","Click"), "Quoted"',
          notes: "+cmd|' /C calc'!A0\nSecond line",
          category: "Food",
          amount: 1234.5,
          currency: "INR",
          date: "2026-12-03",
        }),
        makeTx({
          id: "tx-usd-ignored",
          description: "USD Item",
          amount: 999,
          currency: "USD",
          date: "2026-12-03",
        }),
      ],
      { start: "2026-12-01", end: "2026-12-31" },
      "INR",
    );

    const csv = buildReportCsv(report, { generatedOn: "2026-12-07" });
    expect(csv).not.toContain("USD Item");
    expect(buildReportFilename("INR", report.range)).toBe(
      "fintrack-report-INR-2026-12-01-to-2026-12-31.csv",
    );

    const parsed = Papa.parse<string[]>(csv, { skipEmptyLines: false });
    expect(parsed.errors).toHaveLength(0);

    const txRow = parsed.data.find((row) => row[0] === "2026-12-03" && row[1] === "expense");
    expect(txRow).toBeDefined();
    expect(txRow?.[3]).toBe(`'=HYPERLINK("https://evil.example","Click"), "Quoted"`);
    expect(txRow?.[8]).toBe(`'+cmd|' /C calc'!A0\nSecond line`);
    expect(txRow?.[6]).toBe("1234.50");
    expect(txRow?.[7]).toBe("INR");
  });
});

/* ========================================================================== */
/* 9. Reports & Settings UI loading, error, empty, and active states          */
/* ========================================================================== */

describe("ReportsPage UI states and interactions", () => {
  it("renders loading state while transactions are fetching", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow());
    testEnv.setTransactionsPending(true);

    renderWithProviders(<ReportsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("status", { name: "Loading monthly report chart" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /export csv/i })).toBeDisabled();
  });

  it("renders error alert with retry button when transaction loading fails", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow());
    testEnv.setTransactionsError({ message: "Database temporarily unavailable" });

    renderWithProviders(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/database temporarily unavailable/i);
    });
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("renders empty state when the account has no transactions", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow());
    testEnv.setTransactionRows([]);

    renderWithProviders(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText("No financial reports yet")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /export csv/i })).toBeDisabled();
  });

  it("renders period empty state when transactions exist outside the selected range", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow());
    testEnv.setMockSearch({ from: "2026-01-01", to: "2026-01-31" });
    testEnv.setTransactionRows([makeTxRow({ date: "2026-12-02", amount: 5000, currency: "INR" })]);

    renderWithProviders(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No INR transactions in this date range/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /export csv/i })).toBeDisabled();
  });

  it("switches currencies cleanly without mixing totals and exports CSV on click", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow({ currency: "INR" }));
    testEnv.setMockSearch({ from: "2026-11-01", to: "2026-12-31" });
    testEnv.setTransactionRows([
      makeTxRow({
        id: "tx-inr-1",
        type: "income",
        category: "Salary",
        amount: 25000,
        currency: "INR",
        date: "2026-12-01",
      }),
      makeTxRow({
        id: "tx-inr-2",
        type: "expense",
        category: "Food",
        amount: 5000,
        currency: "INR",
        date: "2026-12-03",
      }),
      makeTxRow({
        id: "tx-usd-1",
        type: "income",
        category: "Freelance",
        amount: 1200,
        currency: "USD",
        date: "2026-12-04",
      }),
    ]);

    const createObjectURL = vi.fn(() => "blob:mock-report");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { writable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { writable: true, value: revokeObjectURL });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderWithProviders(<ReportsPage />);

    const currencyGroup = await screen.findByRole("group", {
      name: /filter metrics by currency/i,
    });
    expect(screen.getByText("Monthly income & expense report (INR)")).toBeInTheDocument();
    fireEvent.click(within(currencyGroup).getByRole("button", { name: /USD/i }));

    await waitFor(() => {
      expect(screen.getByText("Monthly income & expense report (USD)")).toBeInTheDocument();
      expect(screen.getAllByText("No expenses in this period").length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /export csv/i }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /fintrack-report-USD-2026-11-01-to-2026-12-31\.csv/i,
      );
    });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-report");
  });
});

describe("SettingsPage UI states and interactions", () => {
  it("renders signed-out empty state when no user session is active", async () => {
    testEnv.setSessionState(null);
    testEnv.setProfileRow(null);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Sign in to manage settings")).toBeInTheDocument();
    });
  });

  it("allows editing full name, toggling theme with persistence, and signing out", async () => {
    testEnv.setSessionState(makeSession());
    testEnv.setProfileRow(makeProfileRow({ full_name: "Alex Sharma", theme: "light" }));

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByLabelText("Full name")).toHaveValue("Alex Sharma");
      expect(screen.getByLabelText("Account email")).toHaveValue("alex@fintrack.example");
    });

    // Validation error on 1-char name
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/at least 2 characters/i);
    });

    // Valid name save
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Alex Verma" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/profile details updated/i);
    });
    expect(testEnv.getProfileRow()?.full_name).toBe("Alex Verma");

    // Theme change persists
    fireEvent.click(screen.getByRole("button", { name: /Dark/i }));
    await waitFor(() => {
      expect(testEnv.getProfileRow()?.theme).toBe("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    // Sign out redirects to /login
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    await waitFor(() => {
      expect(testEnv.signOut).toHaveBeenCalledTimes(1);
      expect(testEnv.mockNavigate).toHaveBeenCalledWith({ to: "/login", replace: true });
    });
  });
});
