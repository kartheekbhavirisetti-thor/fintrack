import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useNavigate,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider, useAuth } from "../components/auth-provider";
import { CapacitorNativeBridge } from "../components/capacitor-bridge";
import { AppShell } from "../components/layout/app-shell";
import { LogoMark } from "../components/layout/logo";
import { AppProviders } from "../components/providers";
import { Toaster } from "../components/ui/sonner";
import { AUTH_CALLBACK_PATH, sanitizeRedirectPath } from "../lib/auth";
import { AUTH_PATHS } from "../lib/navigation";

function NotFoundComponent() {
  return (
    <div className="flex min-h-[70svh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-[70svh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

const IS_CAPACITOR_SPA = typeof __CAPACITOR_SPA__ !== "undefined" && __CAPACITOR_SPA__ === true;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Each content route sets its own head(). Never add og:image or twitter:image here:
    // every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "FinTrack — Personal financial management" },
      {
        name: "description",
        content: "Track income, expenses, budgets and savings goals in one clear dashboard.",
      },
      { name: "author", content: "FinTrack" },
      { property: "og:title", content: "FinTrack — Personal financial management" },
      {
        property: "og:description",
        content: "Track income, expenses, budgets and savings goals in one clear dashboard.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  ...(IS_CAPACITOR_SPA ? {} : { shellComponent: RootShell }),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function AuthLoadingScreen({ label = "Checking your session..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-svh flex-col items-center justify-center gap-4 bg-surface px-4 pt-safe pb-safe"
    >
      <div className="flex items-center gap-2.5">
        <LogoMark />
        <span className="text-base font-semibold tracking-tight text-foreground">FinTrack</span>
      </div>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" />
        <span>{label}</span>
      </div>
    </div>
  );
}

function AuthRouteGate() {
  const navigate = useNavigate();
  const { pathname, searchStr } = useRouterState({
    select: (state) => ({
      pathname: state.location.pathname,
      searchStr: state.location.searchStr,
    }),
  });
  const { user, loading } = useAuth();
  const normalizedPath = pathname.replace(/\/$/, "") || "/";
  // Sign-in screens stand alone; every other page sits inside the sidebar and header.
  const isAuthPage = AUTH_PATHS.includes(normalizedPath);
  const isAuthCallback = normalizedPath === AUTH_CALLBACK_PATH;

  useEffect(() => {
    if (loading || isAuthCallback) return;

    if (!isAuthPage && !user) {
      const requested = sanitizeRedirectPath(`${pathname}${searchStr}`);
      void navigate({
        to: "/login",
        search: requested ? { redirect: requested } : {},
        replace: true,
      });
      return;
    }

    if (isAuthPage && user) {
      const params = new URLSearchParams(searchStr);
      const target = sanitizeRedirectPath(params.get("redirect"));
      if (target) {
        void navigate({ href: target, replace: true });
      } else {
        void navigate({ to: "/", replace: true });
      }
    }
  }, [isAuthCallback, isAuthPage, loading, navigate, pathname, searchStr, user]);

  if (!isAuthPage) {
    if (loading) return <AuthLoadingScreen label="Loading your workspace..." />;
    if (!user) return <AuthLoadingScreen label="Redirecting to sign in..." />;
    return (
      <AppShell>
        <Outlet />
      </AppShell>
    );
  }

  if (isAuthCallback) {
    return <Outlet />;
  }

  if (!loading && user) {
    return <AuthLoadingScreen label="Opening your dashboard..." />;
  }

  return <Outlet />;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppProviders>
          <CapacitorNativeBridge />
          {/* Required: nested routes render here inside AuthRouteGate. */}
          <AuthRouteGate />
          <Toaster position="top-right" />
        </AppProviders>
      </AuthProvider>
    </QueryClientProvider>
  );
}
