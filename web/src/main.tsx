import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startAuth } from "./auth.ts";
import "./styles.css";

// Before anything renders: the one-time code leaves the address at once (web/src/auth.ts).
startAuth();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
