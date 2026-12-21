import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const serverPort = Number(process.env.PORT ?? 4610);
const target = `http://127.0.0.1:${serverPort}`;

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) } },
  build: { outDir: "../dist/web", emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    // The address printed must be the one of PUBLIC_ORIGIN (scripts/dev.ts): sign-in checks it.
    host: "localhost",
    port: Number(process.env.VITE_PORT ?? serverPort + 1),
    strictPort: true,
    proxy: { "/api": target, "/auth": target, "/mcp": target, "/healthz": target },
  },
});
