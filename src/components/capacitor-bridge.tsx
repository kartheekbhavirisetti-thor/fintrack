import { useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useAuth } from "@/components/auth-provider";
import { isNativePlatform, parseNativeAuthDeepLink } from "@/lib/capacitor";

const ROOT_EXIT_PATHS = new Set(["/", "/login"]);

/**
 * Wires Capacitor native Android listeners (Supabase auth deep links and hardware Back button).
 * Completely inactive on web/SSR where `isNativePlatform()` is false.
 */
export function CapacitorNativeBridge() {
  const router = useRouter();
  const { user } = useAuth();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const pathnameRef = useRef(pathname);
  const userRef = useRef(user);
  pathnameRef.current = pathname;
  userRef.current = user;

  useEffect(() => {
    if (!isNativePlatform()) return;

    let disposed = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    const processedUrls = new Set<string>();

    const handleDeepLinkUrl = (rawUrl: string) => {
      if (disposed || !rawUrl || processedUrls.has(rawUrl)) return;
      const parsed = parseNativeAuthDeepLink(rawUrl);
      if (!parsed) return;

      processedUrls.add(rawUrl);
      const targetHref = `${parsed.path}${parsed.search}${parsed.hash}`;

      // Preserve query parameters and hash tokens on window.location before navigating
      // so AuthCallbackPage can read both PKCE codes and implicit hash fragments.
      window.history.replaceState({}, document.title, targetHref);
      void router.navigate({
        href: targetHref,
        replace: true,
      });
    };

    const registerNativeListeners = async () => {
      try {
        const { App } = await import("@capacitor/app");
        if (disposed) return;

        const urlListener = await App.addListener("appUrlOpen", ({ url }) => {
          handleDeepLinkUrl(url);
        });
        if (disposed) {
          await urlListener.remove();
          return;
        }
        handles.push(urlListener);

        const backListener = await App.addListener("backButton", ({ canGoBack }) => {
          if (disposed) return;
          const normalizedPath = pathnameRef.current.replace(/\/+$/, "") || "/";

          if (ROOT_EXIT_PATHS.has(normalizedPath)) {
            void App.exitApp();
            return;
          }

          if (router.history.canGoBack() || canGoBack) {
            router.history.back();
            return;
          }

          void router.navigate({
            to: userRef.current ? "/" : "/login",
            replace: true,
          });
        });
        if (disposed) {
          await backListener.remove();
          return;
        }
        handles.push(backListener);

        // Handle cold-start deep links when the app was launched directly from an email link.
        const launch = await App.getLaunchUrl();
        if (!disposed && launch?.url) {
          handleDeepLinkUrl(launch.url);
        }
      } catch {
        // Ignore if native plugin bridge is unavailable in a non-native runtime.
      }
    };

    void registerNativeListeners();

    return () => {
      disposed = true;
      for (const handle of handles) {
        void handle.remove();
      }
    };
  }, [router]);

  return null;
}
