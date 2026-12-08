import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { format, isValid, parseISO } from "date-fns";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { useAuth } from "@/components/auth-provider";
import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import { EmptyState, LoadingState } from "@/components/fintrack/states";
import { usePreferences, type Theme } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { validateUpdatePassword, type UpdatePasswordInput } from "@/lib/auth";
import { CURRENCIES, CURRENCY_CODES, isCurrencyCode, type CurrencyCode } from "@/lib/finance";
import { validateProfileUpdate } from "@/lib/profile";
import { pageHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings")({
  head: () =>
    pageHead(
      "Settings",
      "Manage your FinTrack profile, display currency, theme preference, and account security.",
    ),
  component: SettingsPage,
});

const THEME_CHOICES: ReadonlyArray<{
  value: Theme;
  label: string;
  description: string;
  icon: typeof Sun;
}> = [
  {
    value: "light",
    label: "Light",
    description: "Clean bright surface",
    icon: Sun,
  },
  {
    value: "dark",
    label: "Dark",
    description: "Low-glare dark surface",
    icon: Moon,
  },
  {
    value: "system",
    label: "System",
    description: "Match your device setting",
    icon: Monitor,
  },
];

function formatMemberSince(raw: string | undefined): string | null {
  if (!raw) return null;
  const parsed = parseISO(raw);
  if (!isValid(parsed)) return null;
  return format(parsed, "d MMM yyyy");
}

function SettingsPage() {
  const navigate = useNavigate();
  const {
    user,
    profile,
    displayName,
    email,
    initials,
    loading,
    signingOut,
    configured,
    configError,
    signOut,
    updatePassword,
    updateProfile,
  } = useAuth();
  const {
    currency,
    setCurrency,
    theme,
    setTheme,
    savingPreference,
    preferenceError,
    clearPreferenceError,
  } = usePreferences();

  // Profile form state
  const [fullName, setFullName] = useState(profile?.full_name ?? displayName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Preferences feedback state
  const [preferenceSuccess, setPreferenceSuccess] = useState<string | null>(null);
  const [localPreferenceError, setLocalPreferenceError] = useState<string | null>(null);

  // Password form state (never persisted or logged)
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState<
    Partial<Record<keyof UpdatePasswordInput, string>>
  >({});
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Session sign-out error state
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const persistedFullName = profile?.full_name ?? "";
  useEffect(() => {
    setFullName(persistedFullName || displayName);
  }, [persistedFullName, displayName]);

  const memberSince = formatMemberSince(profile?.created_at ?? user?.created_at);
  const isEmailVerified = Boolean(user?.email_confirmed_at);
  const activePreferenceError = localPreferenceError ?? preferenceError;
  const trimmedName = fullName.trim();
  const isNameDirty = trimmedName !== (persistedFullName.trim() || displayName.trim());

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileFeedback(null);
    setNameError(null);

    const validated = validateProfileUpdate({ fullName });
    if (!validated.ok) {
      setNameError(validated.errors.fullName ?? validated.formError ?? "Enter a valid full name");
      return;
    }

    setProfileSaving(true);
    try {
      const updated = await updateProfile({ fullName: validated.data.fullName });
      setFullName(updated.full_name);
      setProfileFeedback({
        type: "success",
        message: "Profile details updated.",
      });
    } catch (error) {
      setProfileFeedback({
        type: "error",
        message: error instanceof Error ? error.message : "Could not update your profile.",
      });
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleCurrencyChange(value: string) {
    if (!isCurrencyCode(value)) return;
    setPreferenceSuccess(null);
    setLocalPreferenceError(null);
    clearPreferenceError();
    try {
      await setCurrency(value as CurrencyCode);
      setPreferenceSuccess(
        `Preferred display currency updated to ${value} (${CURRENCIES[value].name}).`,
      );
    } catch (error) {
      setLocalPreferenceError(
        error instanceof Error
          ? error.message
          : "Could not save your currency preference. Reverted to your previous setting.",
      );
    }
  }

  async function handleThemeChange(nextTheme: Theme) {
    setPreferenceSuccess(null);
    setLocalPreferenceError(null);
    clearPreferenceError();
    try {
      await setTheme(nextTheme);
      const label = THEME_CHOICES.find((item) => item.value === nextTheme)?.label ?? nextTheme;
      setPreferenceSuccess(`Theme preference saved (${label}).`);
    } catch (error) {
      setLocalPreferenceError(
        error instanceof Error
          ? error.message
          : "Could not save your theme preference. Reverted to your previous setting.",
      );
    }
  }

  function clearPasswordError(field: keyof UpdatePasswordInput) {
    setPasswordErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordFeedback(null);
    setPasswordErrors({});

    const validated = validateUpdatePassword({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!validated.ok) {
      setPasswordErrors(validated.errors);
      return;
    }

    setPasswordSaving(true);
    try {
      await updatePassword({
        currentPassword: validated.data.currentPassword,
        newPassword: validated.data.newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordFeedback({
        type: "success",
        message: "Your password has been updated securely.",
      });
    } catch (error) {
      setPasswordFeedback({
        type: "error",
        message: error instanceof Error ? error.message : "Could not update your password.",
      });
    } finally {
      setPasswordSaving(false);
    }
  }

  async function handleSignOut() {
    setSignOutError(null);
    try {
      await signOut();
      await navigate({ to: "/login", replace: true });
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : "Could not sign out right now. Please try again.",
      );
    }
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description="Manage your profile details, display preferences, and account security."
      />

      {!configured && configError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <p>{configError}</p>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <SectionCard>
            <div className="flex items-center gap-4">
              <Skeleton className="size-12 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </SectionCard>
          <SectionCard>
            <LoadingState label="Loading your account settings" />
          </SectionCard>
        </div>
      ) : !user ? (
        <SectionCard>
          <EmptyState
            icon={UserIcon}
            title="Sign in to manage settings"
            description="Your profile, display currency, theme preference, and password settings are available when signed in."
            action={
              <Button asChild>
                <Link to="/login">Go to sign in</Link>
              </Button>
            }
          />
        </SectionCard>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            {/* Profile & Account Details */}
            <SectionCard
              title="Profile & account"
              description="Update how your name appears across FinTrack. Account details stay strictly private to your user profile."
            >
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-surface/50 p-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">{email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className={cn(
                      "gap-1 text-xs font-medium",
                      isEmailVerified
                        ? "border-primary/30 bg-primary/5 text-primary"
                        : "border-warning/40 bg-warning/10 text-warning",
                    )}
                  >
                    <ShieldCheck className="size-3.5" />
                    {isEmailVerified ? "Email verified" : "Verification pending"}
                  </Badge>
                  {memberSince && (
                    <span className="text-xs text-muted-foreground">
                      Member since {memberSince}
                    </span>
                  )}
                </div>
              </div>

              <form onSubmit={handleProfileSubmit} className="space-y-4" noValidate>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-full-name">Full name</Label>
                    <Input
                      id="settings-full-name"
                      type="text"
                      value={fullName}
                      onChange={(event) => {
                        setFullName(event.target.value);
                        setNameError(null);
                        setProfileFeedback(null);
                      }}
                      placeholder="Your full name"
                      autoComplete="name"
                      maxLength={120}
                      disabled={profileSaving}
                      aria-invalid={Boolean(nameError)}
                    />
                    {nameError ? (
                      <p role="alert" className="text-xs text-destructive">
                        {nameError}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">2 to 120 characters.</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="settings-email">Account email</Label>
                    <Input
                      id="settings-email"
                      type="email"
                      value={email}
                      readOnly
                      disabled
                      className="bg-muted/50 text-muted-foreground"
                    />
                    <p className="text-xs text-muted-foreground">
                      Used for authentication and security notifications.
                    </p>
                  </div>
                </div>

                {profileFeedback && (
                  <div
                    role={profileFeedback.type === "error" ? "alert" : "status"}
                    className={cn(
                      "flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-sm",
                      profileFeedback.type === "success"
                        ? "border-primary/30 bg-primary/5 text-foreground"
                        : "border-destructive/30 bg-destructive/10 text-destructive",
                    )}
                  >
                    {profileFeedback.type === "success" ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                    ) : (
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    )}
                    <p>{profileFeedback.message}</p>
                  </div>
                )}

                <div className="flex justify-end">
                  <Button type="submit" disabled={profileSaving || !isNameDirty}>
                    {profileSaving && <Loader2 className="animate-spin" />}
                    {profileSaving ? "Saving..." : "Save profile"}
                  </Button>
                </div>
              </form>
            </SectionCard>

            {/* Preferences */}
            <SectionCard
              title="Preferences"
              description="Customize your preferred display currency and appearance. Changes are saved to your account."
              action={
                savingPreference ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" />
                    Saving...
                  </span>
                ) : (
                  <Palette className="size-4 text-muted-foreground" />
                )
              }
            >
              <div className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="settings-currency">Preferred display currency</Label>
                  <Select
                    value={currency}
                    onValueChange={(value) => void handleCurrencyChange(value)}
                    disabled={savingPreference !== null}
                  >
                    <SelectTrigger id="settings-currency" className="w-full sm:max-w-sm">
                      <SelectValue placeholder="Choose currency" />
                    </SelectTrigger>
                    <SelectContent>
                      {CURRENCY_CODES.map((code) => (
                        <SelectItem key={code} value={code}>
                          {code} · {CURRENCIES[code].symbol} — {CURRENCIES[code].name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Sets your default currency across Dashboard, Budgets, Goals, and Reports.
                    Transactions in different currencies are always reported separately.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <Label>Theme preference</Label>
                  <div
                    role="group"
                    aria-label="Theme preference"
                    className="grid gap-3 sm:grid-cols-3"
                  >
                    {THEME_CHOICES.map((option) => {
                      const Icon = option.icon;
                      const active = theme === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={active}
                          disabled={savingPreference !== null}
                          onClick={() => void handleThemeChange(option.value)}
                          className={cn(
                            "flex cursor-pointer flex-col items-start gap-2 rounded-lg border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                            active
                              ? "border-primary bg-primary/5 text-foreground"
                              : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-surface/60",
                          )}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span
                              className={cn(
                                "flex size-8 items-center justify-center rounded-md",
                                active
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              <Icon className="size-4" />
                            </span>
                            {active && (
                              <span className="text-xs font-medium text-primary">Active</span>
                            )}
                          </div>
                          <div>
                            <p className="text-sm font-medium">{option.label}</p>
                            <p className="text-xs text-muted-foreground">{option.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {preferenceSuccess && !activePreferenceError && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-md border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-sm text-foreground"
                  >
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                    <p>{preferenceSuccess}</p>
                  </div>
                )}

                {activePreferenceError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <p>{activePreferenceError}</p>
                  </div>
                )}
              </div>
            </SectionCard>
          </div>

          <div className="space-y-6 lg:col-span-5">
            {/* Security: Change Password */}
            <SectionCard
              title="Security"
              description="Re-enter your current password to verify your identity before setting a new password."
              action={<Lock className="size-4 text-muted-foreground" />}
            >
              <form onSubmit={handlePasswordSubmit} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="settings-current-password">Current password</Label>
                  <div className="relative">
                    <Input
                      id="settings-current-password"
                      type={showCurrentPassword ? "text" : "password"}
                      value={currentPassword}
                      onChange={(event) => {
                        setCurrentPassword(event.target.value);
                        clearPasswordError("currentPassword");
                        setPasswordFeedback(null);
                      }}
                      autoComplete="current-password"
                      disabled={passwordSaving}
                      aria-invalid={Boolean(passwordErrors.currentPassword)}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      aria-label={
                        showCurrentPassword ? "Hide current password" : "Show current password"
                      }
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>
                  {passwordErrors.currentPassword && (
                    <p role="alert" className="text-xs text-destructive">
                      {passwordErrors.currentPassword}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="settings-new-password">New password</Label>
                  <div className="relative">
                    <Input
                      id="settings-new-password"
                      type={showNewPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(event) => {
                        setNewPassword(event.target.value);
                        clearPasswordError("newPassword");
                        setPasswordFeedback(null);
                      }}
                      autoComplete="new-password"
                      disabled={passwordSaving}
                      aria-invalid={Boolean(passwordErrors.newPassword)}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    >
                      {showNewPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  {passwordErrors.newPassword ? (
                    <p role="alert" className="text-xs text-destructive">
                      {passwordErrors.newPassword}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">Use at least 8 characters.</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="settings-confirm-password">Confirm new password</Label>
                  <div className="relative">
                    <Input
                      id="settings-confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        clearPasswordError("confirmPassword");
                        setPasswordFeedback(null);
                      }}
                      autoComplete="new-password"
                      disabled={passwordSaving}
                      aria-invalid={Boolean(passwordErrors.confirmPassword)}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                      }
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>
                  {passwordErrors.confirmPassword && (
                    <p role="alert" className="text-xs text-destructive">
                      {passwordErrors.confirmPassword}
                    </p>
                  )}
                </div>

                {passwordFeedback && (
                  <div
                    role={passwordFeedback.type === "error" ? "alert" : "status"}
                    className={cn(
                      "flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-sm",
                      passwordFeedback.type === "success"
                        ? "border-primary/30 bg-primary/5 text-foreground"
                        : "border-destructive/30 bg-destructive/10 text-destructive",
                    )}
                  >
                    {passwordFeedback.type === "success" ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                    ) : (
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    )}
                    <p>{passwordFeedback.message}</p>
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={passwordSaving}>
                  {passwordSaving && <Loader2 className="animate-spin" />}
                  {passwordSaving ? "Updating password..." : "Update password"}
                </Button>
              </form>
            </SectionCard>

            {/* Session */}
            <SectionCard
              title="Session"
              description="Sign out of FinTrack on this browser. Your transactions, budgets, and goals stay securely saved."
            >
              <div className="space-y-3">
                {signOutError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <p>{signOutError}</p>
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="w-full justify-center border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  {signingOut ? <Loader2 className="animate-spin" /> : <LogOut />}
                  {signingOut ? "Signing out..." : "Sign out"}
                </Button>
              </div>
            </SectionCard>
          </div>
        </div>
      )}
    </>
  );
}
