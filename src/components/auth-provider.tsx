import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  buildAuthCallbackUrl,
  formatAuthError,
  getUserDisplayName,
  getUserInitials,
} from "@/lib/auth";
import type { ProfileRow } from "@/lib/database.types";
import { updateUserProfile, type ProfileUpdateInput } from "@/lib/profile";
import { isSupabaseConfigured, supabase, supabaseConfigError } from "@/lib/supabase";

export interface SignUpResult {
  needsEmailConfirmation: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  displayName: string;
  email: string;
  initials: string;
  loading: boolean;
  signingOut: boolean;
  configured: boolean;
  configError: string | null;
  signIn: (input: { email: string; password: string }) => Promise<void>;
  signUp: (input: { fullName: string; email: string; password: string }) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (input: { currentPassword: string; newPassword: string }) => Promise<void>;
  updateProfile: (input: ProfileUpdateInput) => Promise<ProfileRow>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchUserProfile(userId: string): Promise<ProfileRow | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("Failed to fetch user profile:", error.message);
    return null;
  }
  return data;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [signingOut, setSigningOut] = useState(false);

  const user = session?.user ?? null;

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      return;
    }
    const row = await fetchUserProfile(userId);
    setProfile(row);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    // Subscribe before getSession() so auth state transitions are never missed.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setLoading(false);

      if (event === "SIGNED_OUT" || !nextSession?.user) {
        setProfile(null);
        queryClient.clear();
        return;
      }

      // Defer profile query outside the auth callback to avoid lock contention.
      const userId = nextSession.user.id;
      window.setTimeout(() => {
        if (!active) return;
        void fetchUserProfile(userId).then((row) => {
          if (active) setProfile(row);
        });
      }, 0);
    });

    void supabase.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error("Failed to restore session:", error.message);
          setSession(null);
          setProfile(null);
          setLoading(false);
          return;
        }

        setSession(data.session);
        if (data.session?.user) {
          const row = await fetchUserProfile(data.session.user.id);
          if (active) setProfile(row);
        } else {
          setProfile(null);
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setProfile(null);
        setLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [queryClient]);

  const signIn = useCallback(async ({ email, password }: { email: string; password: string }) => {
    if (!supabase) {
      throw new Error(supabaseConfigError ?? "Authentication service is not configured.");
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(formatAuthError(error));
    }
    setSession(data.session);
    if (data.user) {
      const row = await fetchUserProfile(data.user.id);
      setProfile(row);
    }
  }, []);

  const signUp = useCallback(
    async ({
      fullName,
      email,
      password,
    }: {
      fullName: string;
      email: string;
      password: string;
    }): Promise<SignUpResult> => {
      if (!supabase) {
        throw new Error(supabaseConfigError ?? "Authentication service is not configured.");
      }
      const trimmedName = fullName.trim();
      const emailRedirectTo = buildAuthCallbackUrl();

      // Full name is passed in user_metadata so the PostgreSQL on_auth_user_created
      // trigger creates the public.profiles row automatically without duplicates.
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: trimmedName },
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
        },
      });

      if (error) {
        throw new Error(formatAuthError(error));
      }

      if (data.session) {
        setSession(data.session);
        if (data.user) {
          const row = await fetchUserProfile(data.user.id);
          setProfile(row);
        }
        return { needsEmailConfirmation: false };
      }

      return { needsEmailConfirmation: true };
    },
    [],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        throw new Error(formatAuthError(error));
      }
      setSession(null);
      setProfile(null);
      queryClient.clear();
    } finally {
      setSigningOut(false);
    }
  }, [queryClient]);

  const resetPassword = useCallback(async (email: string) => {
    if (!supabase) {
      throw new Error(supabaseConfigError ?? "Authentication service is not configured.");
    }
    const redirectTo = buildAuthCallbackUrl();

    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      redirectTo ? { redirectTo } : undefined,
    );
    if (error) {
      throw new Error(formatAuthError(error));
    }
  }, []);

  const updatePassword = useCallback(
    async ({ currentPassword, newPassword }: { currentPassword: string; newPassword: string }) => {
      if (!supabase) {
        throw new Error(supabaseConfigError ?? "Authentication service is not configured.");
      }
      const userEmail = user?.email?.trim();
      if (!userEmail) {
        throw new Error("You must be signed in with an email account to update your password.");
      }

      // Re-authenticate with the user's current password before changing credentials.
      const { data: reauthData, error: reauthError } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (reauthError) {
        const normalized = reauthError.message.toLowerCase();
        if (normalized.includes("invalid login credentials")) {
          throw new Error("Current password is incorrect. Please try again.");
        }
        throw new Error(formatAuthError(reauthError));
      }

      const { data: updateData, error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) {
        throw new Error(formatAuthError(updateError));
      }

      if (reauthData.session) {
        setSession({
          ...reauthData.session,
          user: updateData.user ?? reauthData.session.user,
        });
      }
    },
    [user?.email],
  );

  const updateProfile = useCallback(
    async (input: ProfileUpdateInput): Promise<ProfileRow> => {
      if (!supabase) {
        throw new Error(supabaseConfigError ?? "Authentication service is not configured.");
      }
      if (!user?.id) {
        throw new Error("You must be signed in to update your profile.");
      }
      const updated = await updateUserProfile(user.id, input, supabase);
      setProfile(updated);
      return updated;
    },
    [user?.id],
  );

  const refreshProfile = useCallback(async () => {
    await loadProfile(user?.id);
  }, [loadProfile, user?.id]);

  const displayName = useMemo(() => getUserDisplayName(user, profile), [user, profile]);
  const email = user?.email ?? "";
  const initials = useMemo(() => getUserInitials(displayName, email), [displayName, email]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      displayName,
      email,
      initials,
      loading,
      signingOut,
      configured: isSupabaseConfigured,
      configError: supabaseConfigError,
      signIn,
      signUp,
      signOut,
      resetPassword,
      updatePassword,
      updateProfile,
      refreshProfile,
    }),
    [
      session,
      user,
      profile,
      displayName,
      email,
      initials,
      loading,
      signingOut,
      signIn,
      signUp,
      signOut,
      resetPassword,
      updatePassword,
      updateProfile,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
