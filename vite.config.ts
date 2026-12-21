import { defineConfig } from "vite";

// base "./": the bundle is served from the app's assets by Capacitor.
export default defineConfig({
  base: "./",
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  build: { target: "es2022", outDir: "dist", sourcemap: false },
});
