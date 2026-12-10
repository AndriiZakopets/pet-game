import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { markPressStyle } from "./press-style.ts";
import { Shell } from "./shell.tsx";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");

markPressStyle<HTMLMetaElement>(document); // before React Aria adds an inline <style> the CSP blocks
createRoot(root).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);
