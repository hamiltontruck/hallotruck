import { spawn, spawnSync } from "node:child_process";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";

const candidates = [process.env.CHROME_BIN, chromium.executablePath(), "google-chrome", "chromium", "chromium-browser"]
  .filter(Boolean)
  .map((candidate) => candidate.includes("/") ? candidate : spawnSync("which", [candidate], { encoding: "utf8" }).stdout?.trim());
const chrome = candidates.filter(Boolean).find((path) => spawnSync(path, ["--version"], { stdio: "ignore" }).status === 0);
if (!chrome) throw new Error("Install Chromium or set CHROME_BIN before running browser smoke tests");
const runner = spawn(process.env.npm_execpath ? process.execPath : "npm", [
  ...(process.env.npm_execpath ? [process.env.npm_execpath] : []), "run", "test:e2e-cases",
], {
  stdio: "inherit",
  env: {
    ...process.env,
    HALLO_CHROME_BIN: chrome,
    CHROME_BIN: fileURLToPath(new URL("./legacy-chromium", import.meta.url)),
  },
});
runner.on("exit", (status) => { process.exitCode = status ?? 1; });
