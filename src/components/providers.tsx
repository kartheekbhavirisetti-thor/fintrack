import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/components/auth-provider";
import {
  budgetsQueryKeys,
  createUserBudget,
  deleteUserBudget,
  fetchUserBudgets,
  updateUserBudget,
} from "@/lib/budgets";
import {
  DEFAULT_CURRENCY,
  formatCompactMoney,
  formatMoney,
  isCurrencyCode,
  type Budget,
  type BudgetInput,
  type CurrencyCode,
  type Goal,
  type GoalInput,
  type Transaction,
  type TransactionInput,
} from "@/lib/finance";
import {
  createUserGoal,
  deleteUserGoal,
  fetchUserGoals,
  goalsQueryKeys,
  updateUserGoal,
} from "@/lib/goals";
import { syncNativeStatusBar } from "@/lib/capacitor";
import { isThemePreference } from "@/lib/profile";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  createUserTransaction,
  deleteUserTransaction,
  fetchUserTransactions,
  transactionsQueryKeys,
  updateUserTransaction,
} from "@/lib/transactions";

export type Theme = "light" | "dark" | "system";

interface PreferencesValue {
  currency: CurrencyCode;
  setCurrency: (currency: CurrencyCode) => Promise<void>;
  theme: Theme;
  setTheme: (theme: Theme) => Promise<void>;
  savingPreference: "currency" | "theme" | null;
  preferenceError: string | null;
  clearPreferenceError: () => void;
  money: (amount: number, overrideCurrency?: CurrencyCode) => string;
  compactMoney: (amount: number, overrideCurrency?: CurrencyCode) => string;
}

interface TransactionsValue {
  transactions: Transaction[];
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  addTransaction: (input: TransactionInput) => Promise<Transaction>;
  updateTransaction: (id: string, input: TransactionInput) => Promise<Transaction>;
  deleteTransaction: (id: string) => Promise<void>;
  isSaving: boolean;
  isDeleting: boolean;
}

interface BudgetsValue {
  budgets: Budget[];
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  addBudget: (input: BudgetInput) => Promise<Budget>;
  updateBudget: (id: string, input: BudgetInput) => Promise<Budget>;
  deleteBudget: (id: string) => Promise<void>;
  isSaving: boolean;
  isDeleting: boolean;
}

interface GoalsValue {
  goals: Goal[];
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  addGoal: (input: GoalInput) => Promise<Goal>;
  updateGoal: (id: string, input: GoalInput) => Promise<Goal>;
  deleteGoal: (id: string) => Promise<void>;
  isSaving: boolean;
  isDeleting: boolean;
}

const PreferencesContext = createContext<PreferencesValue | null>(null);
const TransactionsContext = createContext<TransactionsValue | null>(null);
const BudgetsContext = createContext<BudgetsValue | null>(null);
const GoalsContext = createContext<GoalsValue | null>(null);

const EMPTY_TRANSACTIONS: Transaction[] = [];
const EMPTY_BUDGETS: Budget[] = [];
const EMPTY_GOALS: Goal[] = [];

function sortTransactions(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const aCreated = a.createdAt ?? "";
    const bCreated = b.createdAt ?? "";
    if (aCreated !== bCreated) return aCreated < bCreated ? 1 : -1;
    return a.id.localeCompare(b.id);
  });
}

function sortBudgets(list: Budget[]): Budget[] {
  return [...list].sort((a, b) => a.category.localeCompare(b.category));
}

function sortGoals(list: Goal[]): Goal[] {
  return [...list].sort((a, b) => {
    if (a.targetDate !== b.targetDate) return a.targetDate < b.targetDate ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Provides user preferences (synced from Supabase profile) and live Supabase-backed
 * transactions, budgets, and savings goals powered by TanStack Query with per-user cache isolation.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { user, profile, updateProfile } = useAuth();
  const userId = user?.id ?? null;

  const [currency, setCurrencyState] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [theme, setThemeState] = useState<Theme>("light");
  const [savingPreference, setSavingPreference] = useState<"currency" | "theme" | null>(null);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);

  const currencyRef = useRef<CurrencyCode>(currency);
  const themeRef = useRef<Theme>(theme);
  currencyRef.current = currency;
  themeRef.current = theme;

  // Sync currency and theme from the authenticated user's profile when loaded.
  useEffect(() => {
    if (!profile) {
      if (!userId) {
        setCurrencyState(DEFAULT_CURRENCY);
        setThemeState("light");
        setPreferenceError(null);
      }
      return;
    }
    if (isCurrencyCode(profile.currency)) {
      setCurrencyState(profile.currency);
    }
    if (isThemePreference(profile.theme)) {
      setThemeState(profile.theme);
    }
  }, [profile, userId]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      void syncNativeStatusBar(dark);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  const clearPreferenceError = useCallback(() => {
    setPreferenceError(null);
  }, []);

  const setCurrency = useCallback(
    async (next: CurrencyCode) => {
      if (!isCurrencyCode(next)) {
        const message = "Choose a supported currency.";
        setPreferenceError(message);
        throw new Error(message);
      }
      const previous =
        profile && isCurrencyCode(profile.currency) ? profile.currency : currencyRef.current;
      if (!userId) {
        const message = "Please sign in to save your preferred currency.";
        setPreferenceError(message);
        throw new Error(message);
      }
      if (next === previous && currencyRef.current === next) {
        setPreferenceError(null);
        return;
      }

      setPreferenceError(null);
      setCurrencyState(next);
      setSavingPreference("currency");
      try {
        await updateProfile({ currency: next });
      } catch (error) {
        setCurrencyState(previous);
        const message =
          error instanceof Error ? error.message : "Could not save currency preference.";
        setPreferenceError(message);
        throw error instanceof Error ? error : new Error(message);
      } finally {
        setSavingPreference((current) => (current === "currency" ? null : current));
      }
    },
    [profile, updateProfile, userId],
  );

  const setTheme = useCallback(
    async (next: Theme) => {
      if (!isThemePreference(next)) {
        const message = "Choose a valid theme preference.";
        setPreferenceError(message);
        throw new Error(message);
      }
      const previous =
        profile && isThemePreference(profile.theme) ? profile.theme : themeRef.current;
      if (!userId) {
        const message = "Please sign in to save your theme preference.";
        setPreferenceError(message);
        throw new Error(message);
      }
      if (next === previous && themeRef.current === next) {
        setPreferenceError(null);
        return;
      }

      setPreferenceError(null);
      setThemeState(next);
      setSavingPreference("theme");
      try {
        await updateProfile({ theme: next });
      } catch (error) {
        setThemeState(previous);
        const message = error instanceof Error ? error.message : "Could not save theme preference.";
        setPreferenceError(message);
        throw error instanceof Error ? error : new Error(message);
      } finally {
        setSavingPreference((current) => (current === "theme" ? null : current));
      }
    },
    [profile, updateProfile, userId],
  );

  const queryEnabled = Boolean(userId && isSupabaseConfigured);

  /* ---------- Transactions ---------- */

  const txQueryKey = useMemo(
    () => (userId ? transactionsQueryKeys.byUser(userId) : transactionsQueryKeys.all),
    [userId],
  );

  const transactionsQuery = useQuery<Transaction[], Error>({
    queryKey: txQueryKey,
    queryFn: () => (userId ? fetchUserTransactions(userId) : Promise.resolve([])),
    enabled: queryEnabled,
    staleTime: 30_000,
  });

  const createTxMutation = useMutation<Transaction, Error, TransactionInput>({
    mutationFn: (input) => {
      if (!userId) return Promise.reject(new Error("Please sign in to add a transaction."));
      return createUserTransaction(userId, input);
    },
    onSuccess: (created) => {
      if (!userId) return;
      const key = transactionsQueryKeys.byUser(userId);
      queryClient.setQueryData<Transaction[]>(key, (prev) =>
        sortTransactions([created, ...(prev ?? []).filter((item) => item.id !== created.id)]),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const updateTxMutation = useMutation<Transaction, Error, { id: string; input: TransactionInput }>(
    {
      mutationFn: ({ id, input }) => {
        if (!userId) return Promise.reject(new Error("Please sign in to edit a transaction."));
        return updateUserTransaction(userId, id, input);
      },
      onSuccess: (updated) => {
        if (!userId) return;
        const key = transactionsQueryKeys.byUser(userId);
        queryClient.setQueryData<Transaction[]>(key, (prev) =>
          sortTransactions((prev ?? []).map((item) => (item.id === updated.id ? updated : item))),
        );
        void queryClient.invalidateQueries({ queryKey: key });
      },
    },
  );

  const deleteTxMutation = useMutation<void, Error, string>({
    mutationFn: (id) => {
      if (!userId) return Promise.reject(new Error("Please sign in to delete a transaction."));
      return deleteUserTransaction(userId, id);
    },
    onSuccess: (_data, deletedId) => {
      if (!userId) return;
      const key = transactionsQueryKeys.byUser(userId);
      queryClient.setQueryData<Transaction[]>(key, (prev) =>
        (prev ?? []).filter((item) => item.id !== deletedId),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  /* ---------- Budgets ---------- */

  const budgetsQueryKey = useMemo(
    () => (userId ? budgetsQueryKeys.byUser(userId) : budgetsQueryKeys.all),
    [userId],
  );

  const budgetsQuery = useQuery<Budget[], Error>({
    queryKey: budgetsQueryKey,
    queryFn: () => (userId ? fetchUserBudgets(userId) : Promise.resolve([])),
    enabled: queryEnabled,
    staleTime: 30_000,
  });

  const createBudgetMutation = useMutation<Budget, Error, BudgetInput>({
    mutationFn: (input) => {
      if (!userId) return Promise.reject(new Error("Please sign in to add a budget."));
      return createUserBudget(userId, input);
    },
    onSuccess: (created) => {
      if (!userId) return;
      const key = budgetsQueryKeys.byUser(userId);
      queryClient.setQueryData<Budget[]>(key, (prev) =>
        sortBudgets([created, ...(prev ?? []).filter((item) => item.id !== created.id)]),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const updateBudgetMutation = useMutation<Budget, Error, { id: string; input: BudgetInput }>({
    mutationFn: ({ id, input }) => {
      if (!userId) return Promise.reject(new Error("Please sign in to edit a budget."));
      return updateUserBudget(userId, id, input);
    },
    onSuccess: (updated) => {
      if (!userId) return;
      const key = budgetsQueryKeys.byUser(userId);
      queryClient.setQueryData<Budget[]>(key, (prev) =>
        sortBudgets((prev ?? []).map((item) => (item.id === updated.id ? updated : item))),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const deleteBudgetMutation = useMutation<void, Error, string>({
    mutationFn: (id) => {
      if (!userId) return Promise.reject(new Error("Please sign in to delete a budget."));
      return deleteUserBudget(userId, id);
    },
    onSuccess: (_data, deletedId) => {
      if (!userId) return;
      const key = budgetsQueryKeys.byUser(userId);
      queryClient.setQueryData<Budget[]>(key, (prev) =>
        (prev ?? []).filter((item) => item.id !== deletedId),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  /* ---------- Goals ---------- */

  const goalsQueryKey = useMemo(
    () => (userId ? goalsQueryKeys.byUser(userId) : goalsQueryKeys.all),
    [userId],
  );

  const goalsQuery = useQuery<Goal[], Error>({
    queryKey: goalsQueryKey,
    queryFn: () => (userId ? fetchUserGoals(userId) : Promise.resolve([])),
    enabled: queryEnabled,
    staleTime: 30_000,
  });

  const createGoalMutation = useMutation<Goal, Error, GoalInput>({
    mutationFn: (input) => {
      if (!userId) return Promise.reject(new Error("Please sign in to add a savings goal."));
      return createUserGoal(userId, input);
    },
    onSuccess: (created) => {
      if (!userId) return;
      const key = goalsQueryKeys.byUser(userId);
      queryClient.setQueryData<Goal[]>(key, (prev) =>
        sortGoals([created, ...(prev ?? []).filter((item) => item.id !== created.id)]),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const updateGoalMutation = useMutation<Goal, Error, { id: string; input: GoalInput }>({
    mutationFn: ({ id, input }) => {
      if (!userId) return Promise.reject(new Error("Please sign in to edit a savings goal."));
      return updateUserGoal(userId, id, input);
    },
    onSuccess: (updated) => {
      if (!userId) return;
      const key = goalsQueryKeys.byUser(userId);
      queryClient.setQueryData<Goal[]>(key, (prev) =>
        sortGoals((prev ?? []).map((item) => (item.id === updated.id ? updated : item))),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const deleteGoalMutation = useMutation<void, Error, string>({
    mutationFn: (id) => {
      if (!userId) return Promise.reject(new Error("Please sign in to delete a savings goal."));
      return deleteUserGoal(userId, id);
    },
    onSuccess: (_data, deletedId) => {
      if (!userId) return;
      const key = goalsQueryKeys.byUser(userId);
      queryClient.setQueryData<Goal[]>(key, (prev) =>
        (prev ?? []).filter((item) => item.id !== deletedId),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  /* ---------- Stable callbacks ---------- */

  const refetchTransactions = useCallback(async () => {
    if (!userId) return;
    await transactionsQuery.refetch();
  }, [transactionsQuery, userId]);

  const addTransaction = useCallback(
    (input: TransactionInput) => createTxMutation.mutateAsync(input),
    [createTxMutation],
  );
  const updateTransaction = useCallback(
    (id: string, input: TransactionInput) => updateTxMutation.mutateAsync({ id, input }),
    [updateTxMutation],
  );
  const deleteTransaction = useCallback(
    (id: string) => deleteTxMutation.mutateAsync(id),
    [deleteTxMutation],
  );

  const refetchBudgets = useCallback(async () => {
    if (!userId) return;
    await budgetsQuery.refetch();
  }, [budgetsQuery, userId]);

  const addBudget = useCallback(
    (input: BudgetInput) => createBudgetMutation.mutateAsync(input),
    [createBudgetMutation],
  );
  const updateBudget = useCallback(
    (id: string, input: BudgetInput) => updateBudgetMutation.mutateAsync({ id, input }),
    [updateBudgetMutation],
  );
  const deleteBudget = useCallback(
    (id: string) => deleteBudgetMutation.mutateAsync(id),
    [deleteBudgetMutation],
  );

  const refetchGoals = useCallback(async () => {
    if (!userId) return;
    await goalsQuery.refetch();
  }, [goalsQuery, userId]);

  const addGoal = useCallback(
    (input: GoalInput) => createGoalMutation.mutateAsync(input),
    [createGoalMutation],
  );
  const updateGoal = useCallback(
    (id: string, input: GoalInput) => updateGoalMutation.mutateAsync({ id, input }),
    [updateGoalMutation],
  );
  const deleteGoal = useCallback(
    (id: string) => deleteGoalMutation.mutateAsync(id),
    [deleteGoalMutation],
  );

  /* ---------- Context values ---------- */

  const preferences = useMemo<PreferencesValue>(
    () => ({
      currency,
      setCurrency,
      theme,
      setTheme,
      savingPreference,
      preferenceError,
      clearPreferenceError,
      money: (amount, overrideCurrency) => formatMoney(amount, overrideCurrency ?? currency),
      compactMoney: (amount, overrideCurrency) =>
        formatCompactMoney(amount, overrideCurrency ?? currency),
    }),
    [
      currency,
      setCurrency,
      theme,
      setTheme,
      savingPreference,
      preferenceError,
      clearPreferenceError,
    ],
  );

  const transactions = userId ? (transactionsQuery.data ?? EMPTY_TRANSACTIONS) : EMPTY_TRANSACTIONS;
  const budgets = userId ? (budgetsQuery.data ?? EMPTY_BUDGETS) : EMPTY_BUDGETS;
  const goals = userId ? (goalsQuery.data ?? EMPTY_GOALS) : EMPTY_GOALS;

  const transactionsValue = useMemo<TransactionsValue>(
    () => ({
      transactions,
      isLoading: Boolean(queryEnabled && transactionsQuery.isPending),
      isFetching: Boolean(userId && transactionsQuery.isFetching),
      error: transactionsQuery.error ? transactionsQuery.error.message : null,
      refetch: refetchTransactions,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      isSaving: createTxMutation.isPending || updateTxMutation.isPending,
      isDeleting: deleteTxMutation.isPending,
    }),
    [
      transactions,
      queryEnabled,
      transactionsQuery.isPending,
      transactionsQuery.isFetching,
      transactionsQuery.error,
      userId,
      refetchTransactions,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      createTxMutation.isPending,
      updateTxMutation.isPending,
      deleteTxMutation.isPending,
    ],
  );

  const budgetsValue = useMemo<BudgetsValue>(
    () => ({
      budgets,
      isLoading: Boolean(queryEnabled && budgetsQuery.isPending),
      isFetching: Boolean(userId && budgetsQuery.isFetching),
      error: budgetsQuery.error ? budgetsQuery.error.message : null,
      refetch: refetchBudgets,
      addBudget,
      updateBudget,
      deleteBudget,
      isSaving: createBudgetMutation.isPending || updateBudgetMutation.isPending,
      isDeleting: deleteBudgetMutation.isPending,
    }),
    [
      budgets,
      queryEnabled,
      budgetsQuery.isPending,
      budgetsQuery.isFetching,
      budgetsQuery.error,
      userId,
      refetchBudgets,
      addBudget,
      updateBudget,
      deleteBudget,
      createBudgetMutation.isPending,
      updateBudgetMutation.isPending,
      deleteBudgetMutation.isPending,
    ],
  );

  const goalsValue = useMemo<GoalsValue>(
    () => ({
      goals,
      isLoading: Boolean(queryEnabled && goalsQuery.isPending),
      isFetching: Boolean(userId && goalsQuery.isFetching),
      error: goalsQuery.error ? goalsQuery.error.message : null,
      refetch: refetchGoals,
      addGoal,
      updateGoal,
      deleteGoal,
      isSaving: createGoalMutation.isPending || updateGoalMutation.isPending,
      isDeleting: deleteGoalMutation.isPending,
    }),
    [
      goals,
      queryEnabled,
      goalsQuery.isPending,
      goalsQuery.isFetching,
      goalsQuery.error,
      userId,
      refetchGoals,
      addGoal,
      updateGoal,
      deleteGoal,
      createGoalMutation.isPending,
      updateGoalMutation.isPending,
      deleteGoalMutation.isPending,
    ],
  );

  return (
    <PreferencesContext.Provider value={preferences}>
      <TransactionsContext.Provider value={transactionsValue}>
        <BudgetsContext.Provider value={budgetsValue}>
          <GoalsContext.Provider value={goalsValue}>{children}</GoalsContext.Provider>
        </BudgetsContext.Provider>
      </TransactionsContext.Provider>
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("usePreferences must be used inside AppProviders");
  return value;
}

export function useTransactions() {
  const value = useContext(TransactionsContext);
  if (!value) throw new Error("useTransactions must be used inside AppProviders");
  return value;
}

export function useBudgets() {
  const value = useContext(BudgetsContext);
  if (!value) throw new Error("useBudgets must be used inside AppProviders");
  return value;
}

export function useGoals() {
  const value = useContext(GoalsContext);
  if (!value) throw new Error("useGoals must be used inside AppProviders");
  return value;
}
