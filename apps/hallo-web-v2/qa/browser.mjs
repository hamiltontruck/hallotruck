import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const browser = await chromium.launch();
const widths = [320,360,390,412,430,768,1024,1440];
const languages = ['EN','OR','AM'];
const base = 'http://127.0.0.1:4173';

fs.mkdirSync('qa-evidence', { recursive: true });

try {
  for (const width of widths) {
    for (const lang of languages) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        reducedMotion: 'reduce'
      });

      const errors = [];
      page.on('pageerror', e => errors.push(e.message));

      await page.goto(base);
      await page.locator('select').selectOption(lang);
      await page.locator('h1').waitFor();

      assert.equal(
        await page.locator('select').inputValue(),
        lang
      );

      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth >
        window.innerWidth + 1
      );
      assert.equal(overflow, false,
        `Overflow: ${width} ${lang}`);

      const menu = page.locator('.hallo-menu');
      if (await menu.isVisible()) {
        await menu.click();
        assert.equal(
          await menu.getAttribute('aria-expanded'),
          'true'
        );
        await menu.click();
        assert.equal(
          await menu.getAttribute('aria-expanded'),
          'false'
        );
      }

      const tabs = page.getByRole('tab');
      for (let i = 0; i < await tabs.count(); i++) {
        await tabs.nth(i).click();
        assert.equal(
          await tabs.nth(i).getAttribute('aria-selected'),
          'true'
        );
      }

      const expected = [
        'https://hamiltontruck.github.io/hallotruck/customer-mobile/',
        'https://hamiltontruck.github.io/hallotruck/driver-mobile/',
        'https://hamiltontruck.github.io/hallotruck/#/partner/login',
        'https://hamiltontruck.github.io/hallotruck/#/customer/track'
      ];

      const links = await page.locator(
        '.hallo-portal-links a'
      ).evaluateAll(a => a.map(x => x.href));

      for (const url of expected) {
        assert.ok(links.includes(url), url);
      }

      assert.equal(await page.locator('.hallo-hub-grid a').count(), 6);
      assert.equal(await page.locator('.hallo-hero-buttons a').count(), 2);
      assert.equal(await page.locator('.hallo-hero-buttons a').nth(1).getAttribute('href'), expected[3]);
      for (const link of await page.locator('.hallo-hub-grid a').all()) {
        assert.equal(await link.getAttribute('href'), expected[0]);
      }

      await page.screenshot({
        path: `qa-evidence/${width}-${lang}.png`,
        fullPage: true
      });

      assert.deepEqual(errors, []);
      console.log(`PASS ${width}px ${lang}`);
      await page.close();
    }
  }

  const page = await browser.newPage();
  await page.goto(`${base}/admin-design`);
  await page.getByRole('heading', {
    name: 'Page unavailable'
  }).waitFor();

  await page.screenshot({
    path: 'qa-evidence/admin-excluded.png'
  });

  console.log('PASS Admin public route exclusion');
} finally {
  await browser.close();
}
