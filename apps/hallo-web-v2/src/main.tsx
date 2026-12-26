import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Site } from "./Site";
import "./style.css";

const AdminDesign = import.meta.env.DEV
  ? lazy(() =>
      import("./components/generated/HALLOAdminCEOExecutiveControlCenterV2").then(
        (module) => ({ default: module.HALLOAdminCEOExecutiveControlCenterV2 }),
      ),
    )
  : null;

function App() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin-design" && AdminDesign) {
    return (
      <Suspense fallback={<p>Loading local design…</p>}>
        <AdminDesign />
      </Suspense>
    );
  }
  if (path !== "/") {
    return (
      <main className="v2-not-found">
        <h1>Page unavailable</h1>
        <p>
          <a href="/">Return to HALLO</a>
        </p>
      </main>
    );
  }
  return <Site />;
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
import "@fontsource-variable/manrope/index.css";
import "@fontsource/noto-sans-ethiopic/400.css";
import "@fontsource/noto-sans-ethiopic/700.css";
import "./enterprise.css";
import "./polish.css";
