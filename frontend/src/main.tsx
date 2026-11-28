import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Demo / screenshot links: ?user=<id>&theme=dark&large=1 (read by AuthContext / ThemeContext).
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
