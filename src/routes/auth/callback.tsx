import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { AuthLayout } from "@/components/layout/auth-layout";
import { Button } from "@/components/ui/button";
import {
  AUTH_CALLBACK_PATH,
  extractImplicitSessionTokens,
  formatAuthError,
  parseAuthCallbackParams,
} from "@/lib/auth";
import { pageHead } from "@/lib/seo";
import { supabase, supabaseConfigError } from "@/lib/supabase";

export const Route = createFileRoute("/auth/callback")({
  head: () =>
    pageHead("Verifying account", "Completing your FinTrack email verification and sign-in."),
  component: AuthCallbackPage,
});

type CallbackStatus = "verifying" | "verified" | "error";

function AuthCallbackPage() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const { searchStr, hashStr } = useRouterState({
    select: (state) => ({
      searchStr: state.location.searchStr,
      hashStr: state.location.hash,
    }),
  });
  const handledKeyRef = useRef<string | null>(null);
  const [status, setStatus] = useState<CallbackStatus>("verifying");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const rawSearch = searchStr || window.location.search;
    const rawHash = hashStr
      ? hashStr.startsWith("#")
        ? hashStr
        : `#${hashStr}`
      : window.location.hash;
    const invocationKey = `${rawSearch}|${rawHash}`;
    if (handledKeyRef.current === invocationKey) return;
    handledKeyRef.current = invocationKey;

    let active = true;
    setStatus("verifying");
    setErrorMessage(null);

    const completeVerification = async () => {
      const client = supabase;
      if (!client) {
        if (!active) return;
        setErrorMessage(
          supabaseConfigError ?? "Authentication is not configured for this environment.",
        );
        setStatus("error");
        return;
      }

      const params = parseAuthCallbackParams(rawSearch, rawHash);
      const implicitTokens = extractImplicitSessionTokens(rawHash);

      // Remove one-time auth codes or tokens from the address bar after capturing them.
      if (window.location.search || window.location.hash) {
        window.history.replaceState({}, document.title, AUTH_CALLBACK_PATH);
      }

      if (params.errorMessage) {
        if (!active) return;
        setErrorMessage(params.errorMessage);
        setStatus("error");
        return;
      }

      try {
        // getSession() waits for the SDK's initial URL session detection (PKCE or hash)
        // so we never double-exchange a one-time verification code.
        const initial = await client.auth.getSession();
        if (initial.error) {
          throw initial.error;
        }

        let activeSession = initial.data.session;

        if (!activeSession && params.code) {
          const exchanged = await client.auth.exchangeCodeForSession(params.code);
          if (exchanged.error) {
            throw exchanged.error;
          }
          activeSession = exchanged.data.session;
        } else if (!activeSession && params.tokenHash && params.type) {
          const verified = await client.auth.verifyOtp({
            token_hash: params.tokenHash,
            type: params.type,
          });
          if (verified.error) {
            throw verified.error;
          }
          activeSession = verified.data.session;
        } else if (!activeSession && implicitTokens) {
          // Warm-launch native deep links deliver #access_token & #refresh_token after SDK init.
          const hydrated = await client.auth.setSession({
            access_token: implicitTokens.accessToken,
            refresh_token: implicitTokens.refreshToken,
          });
          if (hydrated.error) {
            throw hydrated.error;
          }
          activeSession = hydrated.data.session;
        } else if (!activeSession && params.hasImplicitTokens) {
          // Allow a brief window for hash-based session hydration if still settling.
          activeSession = await new Promise((resolve) => {
            let settled = false;
            const finish = (session: typeof activeSession) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              subscription.unsubscribe();
              resolve(session);
            };
            const {
              data: { subscription },
            } = client.auth.onAuthStateChange((_event, nextSession) => {
              if (nextSession) finish(nextSession);
            });
            const timer = window.setTimeout(() => finish(null), 2000);
          });
        }

        if (!active) return;

        if (activeSession) {
          await refreshProfile();
          if (!active) return;
          toast.success(
            params.type === "recovery"
              ? "Recovery link verified. You can update your password in Settings."
              : "Email verified. Welcome to FinTrack!",
          );
          void navigate({ to: params.type === "recovery" ? "/settings" : "/", replace: true });
          return;
        }

        // Verification link may have confirmed the email without creating a session here.
        if (params.code || params.tokenHash || params.hasImplicitTokens) {
          setStatus("verified");
          return;
        }

        setErrorMessage(
          "No verification token was found in this link. Please sign in or open the link from your confirmation email.",
        );
        setStatus("error");
      } catch (error) {
        if (!active) return;
        setErrorMessage(formatAuthError(error));
        setStatus("error");
      }
    };

    void completeVerification();

    return () => {
      active = false;
    };
  }, [hashStr, navigate, refreshProfile, searchStr]);

  return (
    <AuthLayout
      title={
        status === "verifying"
          ? "Verifying your email"
          : status === "verified"
            ? "Email confirmed"
            : "Verification could not be completed"
      }
      subtitle={
        status === "verifying"
          ? "Please wait while we confirm your FinTrack account and start your session."
          : status === "verified"
            ? "Your email address has been verified. You can now sign in to your dashboard."
            : "The verification link could not be processed."
      }
      footer={
        <>
          Need to start over?{" "}
          <Link to="/login" className="font-medium text-primary-strong hover:underline">
            Go to sign in
          </Link>
        </>
      }
    >
      {status === "verifying" && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 py-4 text-center"
        >
          <Loader2 className="size-6 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Completing your verification...</p>
        </div>
      )}

      {status === "verified" && (
        <div className="space-y-4">
          <div
            role="status"
            className="flex gap-2.5 rounded-md border border-primary/30 bg-primary/10 px-3 py-3 text-sm text-foreground"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
            <p>Your account is ready. Continue to sign in and open your FinTrack dashboard.</p>
          </div>
          <Button asChild className="w-full">
            <Link to="/login">Continue to sign in</Link>
          </Button>
        </div>
      )}

      {status === "error" && (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex gap-2.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{errorMessage ?? "Unable to verify your email link. Please try signing in."}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Button asChild className="w-full">
              <Link to="/login">Back to sign in</Link>
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link to="/register">Create an account</Link>
            </Button>
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
