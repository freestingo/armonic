import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import { stretchCore } from "./stretch-core.ts";

export default defineConfig({
  server: { port: 3000 },
  // The build pre-renders the page through this server. Inside Docker, "localhost"
  // can mean IPv6 while the build connects over IPv4.
  preview: { host: "127.0.0.1" },
  resolve: { tsconfigPaths: true },
  plugins: [
    stretchCore(),
    // Armonic is a private, interactive tool, so pages are rendered in the browser.
    tanstackStart({ spa: { enabled: true } }),
    nitro({
      compressPublicAssets: true,
      compatibilityDate: "2026-12-24",
      serverEntry: "src/nitro/server.ts",
      // The recordings never change. A new set gets a new folder.
      routeRules: {
        "/piano/**": { headers: { "cache-control": "public, max-age=31536000, immutable" } },
      },
    }),
    // React's plugin has to come after TanStack Start's.
    viteReact(),
    tailwindcss(),
  ],
  // The code for the browser's audio thread is built separately.
  worker: { plugins: () => [stretchCore()] },
});
