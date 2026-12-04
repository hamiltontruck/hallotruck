#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const chrome = process.env.HALLO_CHROME_BIN || chromium.executablePath();
const dumpIndex = args.indexOf("--dump-dom");

if (dumpIndex === -1) {
  const result = spawnSync(chrome, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  const url = new URL(args[dumpIndex + 1]);
  const localAddress = /^(localhost|127\.0\.0\.1|\[::1\])$/;
  if (url.protocol !== "http:" || !localAddress.test(url.hostname)) {
    throw new Error("Legacy smoke fixtures must run on a local HTTP server");
  }
  const option = (key) => args.find((arg) => arg.startsWith(key + "="))?.split("=")[1];
  const [width, height] = (option("--window-size") ?? "412,915").split(",").map(Number);
  const budget = Number(option("--virtual-time-budget") ?? 3000);
  const browser = process.env.HALLO_CHROME_WS
    ? await chromium.connect(process.env.HALLO_CHROME_WS, { timeout: 8000 })
    : await chromium.launch({
      executablePath: chrome,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
      timeout: 8000,
    });
  try {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: "block" });
    await page.route("**/*", (route) => localAddress.test(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
    const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 8000 });
    const fixture = await response?.text().catch(() => "");
    if (/\/e2e-(customer|driver)-signup\.html$/.test(url.pathname)) {
      await page.locator("[data-e2e-view] input[autocomplete=name]").waitFor({ state: "attached", timeout: 8000 });
    } else if (fixture?.includes("document.documentElement.dataset.ready =") || fixture?.includes("document.documentElement.dataset.ready=")) {
      await page.locator("html[data-ready]").waitFor({ state: "attached", timeout: 8000 });
    } else {
      await page.waitForTimeout(Math.min(budget, 2200));
    }
    process.stdout.write(await page.content());
  } finally {
    await browser.close();
  }
}
