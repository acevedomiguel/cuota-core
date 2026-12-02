import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BASE = '/cuota-core/';
const PUBLISHED = 'https://acevedomiguel.github.io/cuota-core/';

// --- Accessibility --------------------------------------------------------

for (const width of [375, 1280]) {
  for (const pagePath of [BASE, `${BASE}404.html`]) {
    test(`axe: no serious violations on ${pagePath} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(pagePath);
      const results = await new AxeBuilder({ page }).analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    });
  }
}

// --- Responsive layout -----------------------------------------------------

for (const width of [320, 768, 1440]) {
  test(`no horizontal scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(BASE);
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fits).toBe(true);
  });
}

test('navigation, quickstart command, and footer are usable at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(BASE);
  await expect(page.getByRole('link', { name: 'Features' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Run it locally' })).toBeVisible();
  await page.locator('#quickstart').scrollIntoViewIfNeeded();
  await expect(page.locator('#quickstart pre').first()).toBeVisible();
  await page.locator('.site-footer').scrollIntoViewIfNeeded();
  await expect(page.locator('.site-footer')).toBeVisible();
});

test('reduced motion disables smooth scrolling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(BASE);
  const behavior = await page.evaluate(
    () => getComputedStyle(document.documentElement).scrollBehavior,
  );
  expect(behavior).toBe('auto');
});

// --- Metadata and security -------------------------------------------------

test('homepage metadata is complete', async ({ page }) => {
  await page.goto(BASE);
  await expect(page).toHaveTitle(/Cuota/);
  const description = await page.getAttribute('meta[name="description"]', 'content');
  expect(description?.length).toBeGreaterThan(50);
  const canonical = await page.getAttribute('link[rel="canonical"]', 'href');
  expect(canonical).toBe(PUBLISHED);
  for (const property of ['og:type', 'og:title', 'og:description', 'og:url', 'og:image']) {
    const content = await page.getAttribute(`meta[property="${property}"]`, 'content');
    expect(content, property).toBeTruthy();
  }
  const ogImage = await page.getAttribute('meta[property="og:image"]', 'content');
  expect(ogImage).toBe(`${PUBLISHED}assets/images/social-preview.png`);
  expect(await page.getAttribute('link[rel="icon"]', 'href')).toBeTruthy();
});

test('CSP is restrictive on both pages', async ({ page }) => {
  for (const pagePath of [BASE, `${BASE}404.html`]) {
    await page.goto(pagePath);
    const csp = await page.getAttribute('meta[http-equiv="Content-Security-Policy"]', 'content');
    expect(csp, pagePath).toBeTruthy();
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/(script-src|style-src|img-src)[^;]*\*/);
    expect(csp).toContain("connect-src 'none'");
  }
});

test('no third-party requests and no console errors', async ({ page }) => {
  const external = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://localhost:8321/')) {
      external.push(request.url());
    }
  });
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  await page.goto(BASE);
  await page.waitForLoadState('networkidle');
  expect(external).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('content contains no credential-like strings', async ({ page }) => {
  await page.goto(BASE);
  const html = await page.content();
  expect(html).not.toMatch(/\bsk-[a-z0-9_-]{16,}/i);
});

test('screenshots have explicit dimensions and alt text', async ({ page }) => {
  await page.goto(BASE);
  const img = page.locator('#screenshots img').first();
  await expect(img).toHaveAttribute('width', '1280');
  await expect(img).toHaveAttribute('height', '800');
  const alt = await img.getAttribute('alt');
  expect(alt?.length).toBeGreaterThan(40);
});

// --- 404 behavior ----------------------------------------------------------

test('missing nested path serves the styled 404 with working assets', async ({ page }) => {
  const css = [];
  page.on('response', (response) => {
    if (response.url().endsWith('site.css')) css.push(response.status());
  });
  const response = await page.goto(`${BASE}no/such/page`);
  expect(response.status()).toBe(404);
  await expect(page.getByRole('heading', { name: /page not found/i })).toBeVisible();
  expect(css).toEqual([200]);
  await expect(page.getByRole('link', { name: 'Back to the Cuota homepage' })).toHaveAttribute(
    'href',
    BASE,
  );
});

// --- Progressive enhancement -------------------------------------------------

test('copy button copies the quickstart command and announces it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(BASE);
  const button = page.locator('.copy-button').first();
  await button.click();
  await expect(button).toHaveText('copied');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('npm run build:server');
});

// --- Performance budgets ----------------------------------------------------

const KiB = 1024;
const read = (path) => readFileSync(new URL(`../../site/${path}`, import.meta.url));
const gzSize = (path) => gzipSync(read(path)).length;

test('asset size budgets', () => {
  expect(read('index.html').length).toBeLessThanOrEqual(50 * KiB);
  expect(gzSize('assets/css/site.css')).toBeLessThanOrEqual(30 * KiB);
  expect(gzSize('assets/js/site.js')).toBeLessThanOrEqual(15 * KiB);
  expect(statSync(new URL('../../site/assets/images/dashboard.avif', import.meta.url)).size)
    .toBeLessThanOrEqual(400 * KiB);
});
