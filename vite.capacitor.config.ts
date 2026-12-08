import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const MOBILE_HTML_ENTRY = "index.capacitor.html";

/**
 * Emits the dedicated `index.capacitor.html` entry as `dist-mobile/index.html`
 * without adding a root `index.html` that would interfere with TanStack Start SSR.
 */
function renameCapacitorHtmlPlugin(): Plugin {
  return {
    name: "fintrack-rename-capacitor-html",
    enforce: "post",
    generateBundle(_options, bundle) {
      const htmlAsset = bundle[MOBILE_HTML_ENTRY];
      if (!htmlAsset || htmlAsset.type !== "asset") return;
      this.emitFile({
        type: "asset",
        fileName: "index.html",
        source: htmlAsset.source,
      });
      delete bundle[MOBILE_HTML_ENTRY];
    },
  };
}

export default defineConfig({
  base: "/",
  publicDir: "public",
  define: {
    __CAPACITOR_SPA__: JSON.stringify(true),
  },
  css: {
    transformer: "lightningcss",
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      "@": resolve(__dirname, "src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  plugins: [tailwindcss(), viteReact(), renameCapacitorHtmlPlugin()],
  build: {
    outDir: "dist-mobile",
    emptyOutDir: true,
    rolldownOptions: {
      input: resolve(__dirname, MOBILE_HTML_ENTRY),
    },
  },
});
