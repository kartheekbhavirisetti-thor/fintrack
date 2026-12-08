import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import { useAuth } from "@/components/auth-provider";
import { FormField } from "@/components/fintrack/form-field";
import { AuthLayout } from "@/components/layout/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { validateForgotPassword } from "@/lib/auth";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/forgot-password")({
  head: () =>
    pageHead("Reset password", "Request a password reset link for your FinTrack account."),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { resetPassword, configured, configError } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const result = validateForgotPassword({ email });
    if (!result.ok) {
      setError(result.errors.email);
      return;
    }

    setError(undefined);
    setSubmitting(true);
    try {
      await resetPassword(result.data.email);
      setSentTo(result.data.email);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Unable to send reset link. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        subtitle="If an account matches that address, we sent a password reset link."
        footer={
          <Link to="/login" className="font-medium text-primary-strong hover:underline">
            Back to sign in
          </Link>
        }
      >
        <div role="status" className="space-y-4 rounded-lg border bg-card p-5 text-sm shadow-card">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
              <CheckCircle2 className="size-5" />
            </span>
            <div>
              <p className="font-medium text-foreground">Reset link requested</p>
              <p className="mt-1 text-muted-foreground">
                Check the inbox for <span className="font-medium text-foreground">{sentTo}</span>{" "}
                and follow the link to choose a new password.
              </p>
            </div>
          </div>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">Return to sign in</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your email address and we will send you a password reset link."
      footer={
        <Link to="/login" className="font-medium text-primary-strong hover:underline">
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="space-y-4">
        {!configured && (
          <div
            role="alert"
            className="flex gap-2.5 rounded-md border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm text-foreground"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              Authentication is not configured yet.{" "}
              {configError ?? "Set your Supabase environment variables to reset passwords."}
            </p>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="flex gap-2.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{submitError}</p>
          </div>
        )}

        <FormField label="Email address" htmlFor="reset-email" error={error}>
          <Input
            id="reset-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (error) setError(undefined);
            }}
            disabled={submitting}
            aria-invalid={!!error}
          />
        </FormField>

        <Button type="submit" className="w-full" disabled={submitting || !configured}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin" />
              Sending link...
            </>
          ) : (
            "Send reset link"
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
