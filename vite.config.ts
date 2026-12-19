import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 3000,
    host: "0.0.0.0",
    allowedHosts: true as const,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
