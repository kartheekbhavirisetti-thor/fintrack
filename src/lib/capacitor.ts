import { Capacitor } from "@capacitor/core";

export const NATIVE_AUTH_SCHEME = "fintrack";
export const NATIVE_AUTH_CALLBACK_URL = `${NATIVE_AUTH_SCHEME}://auth/callback`;

/** Returns true only when running inside a native Capacitor runtime (Android / iOS). */
export function isNativePlatform(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Returns true only when running inside the native Capacitor Android app. */
export function isAndroidPlatform(): boolean {
  if (!isNativePlatform()) return false;
  try {
    return Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export interface ParsedNativeAuthDeepLink {
  path: "/auth/callback";
  search: string;
  hash: string;
}

/**
 * Validates and extracts query/hash auth tokens from a `fintrack://auth/callback` deep link.
 * Rejects all other schemes and paths to prevent spoofed deep links or open redirects.
 */
export function parseNativeAuthDeepLink(rawUrl: string): ParsedNativeAuthDeepLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol.toLowerCase() !== `${NATIVE_AUTH_SCHEME}:`) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");

  const isCallbackRoute =
    (host === "auth" && normalizedPath === "/callback") ||
    (host === "" && normalizedPath === "/auth/callback");

  if (!isCallbackRoute) {
    return null;
  }

  return {
    path: "/auth/callback",
    search: parsed.search,
    hash: parsed.hash,
  };
}

function sanitizeExportFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop()?.trim() ?? "fintrack-report.csv";
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._]+/, "");
  if (!cleaned) return "fintrack-report.csv";
  return cleaned.toLowerCase().endsWith(".csv") ? cleaned : `${cleaned}.csv`;
}

/**
 * Saves a CSV report to the app's private cache directory and opens the native Android
 * share sheet so the user can save or share the report without broad storage permissions.
 */
export async function exportCsvNatively(
  filename: string,
  csvContent: string,
): Promise<"shared" | "cancelled"> {
  if (!isNativePlatform()) {
    throw new Error("Native CSV export is only available inside the mobile app.");
  }

  const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share"),
  ]);

  const safeFilename = sanitizeExportFilename(filename);
  const path = `exports/${safeFilename}`;

  const written = await Filesystem.writeFile({
    path,
    data: csvContent,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });

  try {
    await Share.share({
      title: safeFilename,
      text: "FinTrack financial report (CSV)",
      files: [written.uri],
      dialogTitle: "Export FinTrack CSV Report",
    });
    return "shared";
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("cancel") || message.includes("abort") || message.includes("dismiss")) {
      return "cancelled";
    }
    throw error;
  }
}

const LIGHT_STATUS_BAR_BG = "#ffffff";
const DARK_STATUS_BAR_BG = "#17181c";

/**
 * Synchronizes the native Android status bar icon style and background color with FinTrack's
 * active Light or Dark theme. Safe no-op on web and resilient on Android 15+ edge-to-edge.
 */
export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativePlatform()) return;

  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    // In @capacitor/status-bar: Style.Dark = light icons for dark backgrounds;
    // Style.Light = dark icons for light backgrounds.
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });

    if (isAndroidPlatform()) {
      // Background color and overlay toggles are supported on Android < 15 and ignored on 15+.
      await StatusBar.setOverlaysWebView({ overlay: false }).catch(() => undefined);
      await StatusBar.setBackgroundColor({
        color: isDark ? DARK_STATUS_BAR_BG : LIGHT_STATUS_BAR_BG,
      }).catch(() => undefined);
    }
  } catch {
    // Never break app rendering if a status bar call is unsupported on a device.
  }
}
