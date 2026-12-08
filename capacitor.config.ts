import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.fintrack.app",
  appName: "FinTrack",
  webDir: "dist-mobile",
  server: {
    androidScheme: "https",
  },
  plugins: {
    SystemBars: {
      // Injects --safe-area-inset-* CSS variables on Android 15+ edge-to-edge displays
      // while keeping standard env(safe-area-inset-*) working on modern WebViews.
      insetsHandling: "css",
    },
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#ffffff",
    },
  },
};

export default config;
