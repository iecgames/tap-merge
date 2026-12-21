import { defineConfig } from "vite";

// base "./": the bundle is served from the app's assets by Capacitor.
export default defineConfig({
  base: "./",
  // assetsDir "app": public/assets is the game's own art folder (assets/<id>.png), kept apart from the bundle.
  build: { target: "es2022", outDir: "dist", assetsDir: "app", sourcemap: false },
});
