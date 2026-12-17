import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/ui/app.css";
import { forwardErrors } from "@/bridge";
import { App } from "./App";

forwardErrors();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
