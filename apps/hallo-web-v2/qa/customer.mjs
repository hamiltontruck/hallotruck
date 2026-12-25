import { chromium } from "playwright";
import assert from "node:assert/strict";
import { build } from "vite";
import fs from "node:fs";
import path from "node:path";
fs.mkdirSync("qa-evidence", { recursive: true });
const dir = fs.mkdtempSync(path.resolve("qa-evidence/customer-"));
process.env.VITE_SUPABASE_URL = "https://qa.invalid";
process.env.VITE_SUPABASE_ANON_KEY = "local-test";
await build({ build: { outDir: dir } });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  let denied = "";
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.host === "web.invalid")
      return r.fulfill({
        path: path.join(dir, u.pathname === "/" ? "index.html" : u.pathname),
      });
    assert.equal(u.host, "qa.invalid");
    const name = u.pathname.split("/").pop();
    const user = {
      id: "test-owner",
      aud: "authenticated",
      role: "authenticated",
    };
    const responses = {
      token: {
        access_token: "local-only",
        refresh_token: "test",
        expires_in: 3600,
        token_type: "bearer",
        user,
      },
      user,
      profiles: { role: denied === "role" ? "driver" : "customer" },
      customer_get_profile: [
        {
          id: denied === "profile" ? "other" : user.id,
          full_name: "QA",
          phone: null,
        },
      ],
      orders:
        denied === "orders"
          ? [{ customer_id: "other", tracking_id: "PRIVATE" }]
          : [],
      notifications: [],
    };
    if (name === "orders")
      assert.equal(u.searchParams.get("customer_id"), "eq.test-owner");
    if (name === "notifications")
      assert.equal(u.searchParams.get("user_id"), "eq.test-owner");
    assert.ok(name in responses, name);
    return r.fulfill({ json: responses[name] });
  });
  await page.goto("https://web.invalid/#dashboard");
  await page.fill("[name=email]", "test@example.invalid");
  await page.fill("[name=password]", "test-only");
  await page.locator("form button").first().click();
  await page.locator(".workspace h2").first().waitFor();
  for (const width of [320, 360, 390, 412, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of ["EN", "OR", "AM"]) {
      await page.locator("header select").selectOption(lang);
      for (const route of [
        "dashboard",
        "orders",
        "track",
        "payments",
        "alerts",
        "profile",
        "book",
        "quote",
      ]) {
        await page
          .locator(':is(.sidebar,.bottom) a[href="#' + route + '"]:visible')
          .click();
        await page
          .locator(
            ':is(.sidebar,.bottom) a[aria-current][href="#' +
              route +
              '"]:visible',
          )
          .waitFor();
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [...document.querySelectorAll("input,select")].every(
                (i) => parseFloat(getComputedStyle(i).fontSize) >= 16,
              ),
          ),
          [route, width, lang].join(" "),
        );
        if (
          route === "dashboard" &&
          lang === "EN" &&
          [390, 1440].includes(width)
        )
          await page.screenshot({
            path: "qa-evidence/dashboard-" + width + ".png",
            fullPage: true,
          });
      }
    }
    console.log("PASS customer layouts", width);
  }
  await page.locator("header select").selectOption("EN");
  for (denied of ["role", "profile", "orders"]) {
    await page.reload();
    await page.locator(".workspace aside").waitFor();
    assert.ok(!(await page.locator("body").innerText()).includes("PRIVATE"));
  }
  assert.deepEqual(errors, []);
  console.log("PASS rejected foreign role, profile and order");
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
