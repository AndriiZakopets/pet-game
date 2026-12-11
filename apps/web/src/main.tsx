import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installErrorReporter } from "./client-errors.ts";
import { markPressStyle } from "./press-style.ts";
import { Shell } from "./shell.tsx";
import "./styles.css";

// First, so an error while the shell starts is reported too (ADR-0013 → Errors).
installErrorReporter(window, () => location.pathname);

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");

markPressStyle<HTMLMetaElement>(document); // before React Aria adds an inline <style> the CSP blocks
createRoot(root).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);
