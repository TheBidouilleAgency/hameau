import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const API_PORT = Number(process.env.HAMEAU_PORT || 7420);
const API = `http://127.0.0.1:${API_PORT}`;

export default defineConfig({
  root: "web",
  plugins: [react()],
  // three.js (the 3D view) and xterm.js (the terminal) are the big chunks; both load after the page.
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    rollupOptions: { input: { index: resolve(import.meta.dirname, "web/index.html") } },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      // The API server only trusts its own Host/Origin: rewrite both in dev.
      "/api": { target: API, changeOrigin: true, headers: { origin: API } },
    },
  },
});
