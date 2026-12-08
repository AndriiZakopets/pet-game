import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static SPA (ADR-0006). `pnpm build` also writes dist/third-party-licenses.txt (ADR-0023).
export default defineConfig({
  plugins: [react()],
  build: { target: "es2024" },
  // Fixed ports: the room server allows only these origins (5173 dev, 4173 preview), so a busy port
  // fails loudly instead of moving to one whose requests would all be refused.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
