import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync } from "node:fs";

export default defineConfig({
  plugins: [react(), {
    name: "customer-vehicle-assets",
    apply: "build",
    closeBundle() {
      // Vercel serves this app at /; Pages serves it at /customer-mobile/.
      // Include the shared catalog in standalone builds as well as Pages.
      cpSync(new URL("../../public/vehicles/", import.meta.url), new URL("./dist/vehicles/", import.meta.url), { recursive: true });
    },
  }],
  base: "./",
  server: {
    host: "0.0.0.0",
    allowedHosts: ["terminal.local"],
  },
});
