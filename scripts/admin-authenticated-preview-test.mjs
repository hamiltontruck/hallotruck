import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || "/usr/bin/chromium", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  let role = "admin";
  let driverStatus = "approved";
  const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "qa@hallo.invalid", app_metadata: {}, user_metadata: {}, created_at: "2026-12-04T00:00:00Z" };
  const payload = Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  const session = { access_token: "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." + payload + ".fixture", refresh_token: "qa-refresh", expires_in: 3600, token_type: "bearer", user };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "localhost") return route.continue();
    if (url.hostname !== "hallo-audit.invalid") return route.abort();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-range": "0-0/0" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    let json = [];
    if (url.pathname === "/auth/v1/token") json = session;
    else if (url.pathname === "/auth/v1/user") json = user;
    else if (url.pathname.endsWith("/profiles") && url.searchParams.get("select") === "role,driver_status") json = [{ role, driver_status: driverStatus }];
    return route.fulfill({ json, headers });
  });
  const base = "http://localhost:3000/hallotruck/#";
  const dispatch = () => page.getByRole("heading", { name: "Partner job requests", exact: true, level: 1 });
  await page.goto(base + "/admin/partner-dispatch");
  await page.getByRole("heading", { name: "CEO / Admin login" }).waitFor();
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Open control center" }).click();
  await dispatch().waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, heading] of [
      ["/admin/partner-dispatch", "Partner job requests"],
      ["/admin/fleet-maintenance", "Fleet control center"],
      ["/admin/operations", "Operations overview"],
      ["/admin/operations?section=Live%20trips", "Live trips"],
      ["/admin/finance", "Finance Dashboard V3"],
    ]) {
      await page.goto(base + path);
      await page.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor({ timeout: 15000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, path + " overflow at " + width);
    }
    console.log("PASS authenticated Admin routes and horizontal overflow at " + width + "px");
  }
  for (const [nextRole, nextStatus] of [["customer", "approved"], ["admin", "suspended"], ["ceo", "approved"]]) {
    role = nextRole;
    driverStatus = nextStatus;
    await page.goto(base + "/admin/partner-dispatch");
    await page.reload();
    if (nextRole === "ceo") await dispatch().waitFor();
    else await page.getByRole("alert").filter({ hasText: "does not have CEO or Admin access" }).waitFor();
    console.log("PASS route guard " + nextRole + " / " + nextStatus);
  }
} finally {
  await browser.close();
}
