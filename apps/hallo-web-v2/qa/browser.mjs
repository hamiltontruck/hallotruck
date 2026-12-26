import { checkVisualLayout, viewports } from "./visual-layout.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const widths = [320, 360, 390, 412, 430, 768, 1024, 1440];
const languages = ["EN", "OR", "AM"];
const base = "http://127.0.0.1:4173";

fs.mkdirSync("qa-evidence", { recursive: true });

try {
  for (const [index, viewport] of viewports(widths).entries()) {
    const width = widths[index];
    for (const lang of languages) {
      const page = await browser.newPage({
        viewport,
        reducedMotion: "reduce",
      });

      const errors = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text() + m.location().url);
      });
      page.on("pageerror", (e) => errors.push(e.message));

      await page.goto(base);
      await page.locator("select").selectOption(lang);
      await page.locator("h1").waitFor();

      assert.equal(await page.locator("select").inputValue(), lang);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      assert.equal(overflow, false, `Overflow: ${width} ${lang}`);

      const menu = page.locator(".hallo-menu");
      if (await menu.isVisible()) {
        await menu.click();
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        await menu.click();
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
      }

      const expected = [
        "http://127.0.0.1:4173/#dashboard",
        "https://hamiltontruck.github.io/hallotruck/driver-mobile/",
        "https://hamiltontruck.github.io/hallotruck/#/partner/login",
        base + "/#support",
      ];

      const links = await page
        .locator(".hallo-portal-links a")
        .evaluateAll((a) => a.map((x) => x.href));

      for (const url of expected) {
        assert.ok(links.includes(url), url);
      }

      assert.deepEqual(
        await page
          .locator(".service")
          .evaluateAll((links) => links.map((a) => a.hash)),
        ["#book", "#track", "#quote"],
      );
      await page
        .locator(".vehicle img")
        .evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
      await checkVisualLayout(page);
      await page.screenshot({
        path: `qa-evidence/${width}-${lang}.png`,
        fullPage: true,
      });

      await page.locator("#fleet button").last().click();
      assert.equal(
        await page.locator(".vehicle").getAttribute("href"),
        "#book/4",
      );
      await page.locator(".diagram button").last().click();
      assert.equal(
        await page.locator(".network a").getAttribute("href"),
        "#orders",
      );
      await page.locator(".tracker input").fill("QA-ID");
      await page.locator(".tracker button").click();
      await page.locator("input[type=email]").waitFor();
      assert.equal(new URL(page.url()).hash, "#track/QA-ID");
      const capture = async (name) => {
        if (lang === "EN" && [390, 1440].includes(width))
          await page.screenshot({
            path: "qa-evidence/" + name + "-" + width + ".png",
            fullPage: true,
          });
      };
      await capture("login");
      await page.locator("button.muted").click();
      await page.locator("input[type=tel]").waitFor();
      await capture("registration");
      for (const hash of [
        "book",
        "quote",
        "payments",
        "orders",
        "profile",
        "alerts",
        "support",
      ]) {
        await page.goto(base + "/#" + hash);
        await page
          .locator(
            hash === "support" ? 'a[href^="mailto"]' : "input[type=email]",
          )
          .waitFor();
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      await checkVisualLayout(page);
      await capture("support");
      await page.locator("details summary").first().click();
      await page.locator("input[type=search]").fill("ZZZZ");
      assert.equal(await page.locator("details").count(), 0);
      assert.deepEqual(errors, []);
      console.log(`PASS ${viewport.width}×${viewport.height} ${lang}`);
      await page.close();
    }
  }

  const page = await browser.newPage();
  await page.goto(`${base}/admin-design`);
  await page
    .getByRole("heading", {
      name: "Page unavailable",
    })
    .waitFor();

  await page.screenshot({
    path: "qa-evidence/admin-excluded.png",
  });

  console.log("PASS Admin public route exclusion");
} finally {
  await browser.close();
}
