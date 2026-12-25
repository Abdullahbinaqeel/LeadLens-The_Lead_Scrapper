import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { target: "es2022", assetsInlineLimit: 0 },
  // Host is left unchanged so the API sees requests from the page's own address.
  server: { host: "127.0.0.1", port: 5183, proxy: { "/api": "http://127.0.0.1:8420" } },
});
