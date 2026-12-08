import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { FormField } from "@/components/fintrack/form-field";
import { AuthLayout } from "@/components/layout/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { validateRegister, type RegisterInput } from "@/lib/auth";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/register")({
  head: () => pageHead("Create account", "Create your personal FinTrack account."),
  component: RegisterPage,
});

type RegisterErrors = Partial<Record<keyof RegisterInput, string | undefined>>;

function RegisterPage() {
  const navigate = useNavigate();
  const { signUp, configured, configError } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const result = validateRegister({ fullName, email, password, confirmPassword });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const outcome = await signUp({
        fullName: result.data.fullName,
        email: result.data.email,
        password: result.data.password,
      });

      if (outcome.needsEmailConfirmation) {
        setConfirmationEmail(result.data.email);
        toast.success("Account created — check your email to confirm");
      } else {
        toast.success("Welcome to FinTrack!");
        void navigate({ to: "/", replace: true });
      }
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Unable to create account. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmationEmail) {
    return (
      <AuthLayout
        title="Check your email"
        subtitle="We sent a confirmation link to activate your account."
        footer={
          <Link to="/login" className="font-medium text-primary-strong hover:underline">
            Return to sign in
          </Link>
        }
      >
        <div role="status" className="space-y-4 rounded-lg border bg-card p-5 text-sm shadow-card">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
              <CheckCircle2 className="size-5" />
            </span>
            <div>
              <p className="font-medium text-foreground">Confirmation link sent</p>
              <p className="mt-1 text-muted-foreground">
                Open the verification email sent to{" "}
                <span className="font-medium text-foreground">{confirmationEmail}</span>, then sign
                in to access your dashboard.
              </p>
            </div>
          </div>
          <Button asChild className="w-full">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start tracking your income, spending, budgets and savings goals."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-primary-strong hover:underline">
            Sign in
          </Link>
        </>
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
              {configError ?? "Set your Supabase environment variables to create an account."}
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

        <FormField label="Full name" htmlFor="register-name" error={errors.fullName}>
          <Input
            id="register-name"
            type="text"
            autoComplete="name"
            placeholder="Alex Johnson"
            maxLength={120}
            value={fullName}
            onChange={(event) => {
              setFullName(event.target.value);
              if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
            }}
            disabled={submitting}
            aria-invalid={!!errors.fullName}
          />
        </FormField>

        <FormField label="Email address" htmlFor="register-email" error={errors.email}>
          <Input
            id="register-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
            }}
            disabled={submitting}
            aria-invalid={!!errors.email}
          />
        </FormField>

        <FormField
          label="Password"
          htmlFor="register-password"
          error={errors.password}
          hint="Use at least 8 characters."
        >
          <div className="relative">
            <Input
              id="register-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Create a password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
              }}
              disabled={submitting}
              aria-invalid={!!errors.password}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </FormField>

        <FormField
          label="Confirm password"
          htmlFor="register-confirm-password"
          error={errors.confirmPassword}
        >
          <div className="relative">
            <Input
              id="register-confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (errors.confirmPassword) {
                  setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                }
              }}
              disabled={submitting}
              aria-invalid={!!errors.confirmPassword}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </FormField>

        <Button type="submit" className="w-full" disabled={submitting || !configured}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin" />
              Creating account...
            </>
          ) : (
            "Create account"
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
