import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static SPA (ADR-0006). `pnpm build` also writes dist/third-party-licenses.txt (ADR-0023).
export default defineConfig({
  plugins: [react()],
  build: { target: "es2024" },
});
