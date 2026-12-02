// Captures the deployed app screenshots from a throwaway instance seeded with
// synthetic data. Run from the repository root after `npm run build:server`:
//
//   node scripts/capture-app-screenshots.mjs
//
// Writes site/assets/images/{dashboard,analytics,mobile}.png. Never point this
// at a real instance: it creates accounts and expenses.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const PORT = 3997;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'synthetic-pass-1234';
const ALEX = { name: 'Alex Chen', email: 'alex@example.com' };
const SAM = { name: 'Sam Rivera', email: 'sam@example.com' };

const tmp = await mkdtemp(join(tmpdir(), 'cuota-shots-'));
const images = 'site/assets/images';
await mkdir(images, { recursive: true });

const server = spawn('node', ['build/server/main.js'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    DATABASE_URL: `file:${join(tmp, 'cuota.db')}`,
    RECEIPTS_DIR: join(tmp, 'receipts'),
    ALLOWED_EMAILS: `${ALEX.email},${SAM.email}`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', (chunk) => process.stderr.write(chunk));

let browser;

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${BASE}/healthz`);
      if (res.status === 200) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('the app did not become healthy');
}

// --- Minimal HTTP seeding (mirrors scripts/smoke.mjs) -----------------------

let cookie = '';
function absorb(res) {
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length > 0) cookie = set.map((entry) => entry.split(';')[0]).join('; ');
}
async function request(path, init = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set('cookie', cookie);
  if (init.body) headers.set('content-type', 'application/x-www-form-urlencoded');
  const res = await fetch(BASE + path, { ...init, headers, redirect: init.redirect ?? 'manual' });
  absorb(res);
  return res;
}
const csrfOf = (html) => {
  const token = html.match(/name="_csrf" value="([^"]+)"/)?.[1];
  if (!token) throw new Error('no CSRF token on the page');
  return token;
};
// GETs follow redirects: a fresh instance 303s /login to /setup, and later
// /login is the form itself. POSTs stay manual so a 303 signals success.
const htmlOf = async (path) => (await request(path, { redirect: 'follow' })).text();
const post = (path, fields) =>
  request(path, { method: 'POST', body: new URLSearchParams(fields) });

async function seed() {
  let html = await htmlOf('/login');
  if (html.includes('action="/setup"')) {
    await post('/setup', {
      _csrf: csrfOf(html),
      name: ALEX.name,
      email: ALEX.email,
      password: PASSWORD,
    });
    // Drop the session so the next steps start signed out.
    cookie = '';
  }

  html = await htmlOf('/login');
  await post('/signup', {
    _csrf: csrfOf(html),
    name: SAM.name,
    email: SAM.email,
    password: PASSWORD,
  });
  cookie = '';

  html = await htmlOf('/login');
  await post('/login', { _csrf: csrfOf(html), email: ALEX.email, password: PASSWORD });

  const incomes = await htmlOf('/incomes');
  const ids = [...incomes.matchAll(/name="userId" value="(\d+)"/g)].map((m) => Number(m[1]));
  if (ids.length < 2) throw new Error(`expected two accounts, found ${ids.length}`);
  const [alexId, samId] = ids;
  const csrf = csrfOf(incomes);

  await post('/incomes', { _csrf: csrf, userId: String(alexId), amount: '62000' });
  await post('/incomes', { _csrf: csrf, userId: String(samId), amount: '38000' });

  const today = new Date().toISOString().slice(0, 10);
  const expenses = [
    ['4280.00', 'Monthly rent', 'housing', 'me'],
    ['612.40', 'Weekly groceries', 'groceries', String(samId)],
    ['248.00', 'Electricity', 'utilities', 'me'],
    ['96.50', 'Coffee and lunch', 'dining', String(samId)],
    ['120.00', 'Train and ferry', 'transport', 'me'],
    ['340.00', 'Pharmacy', 'health', String(samId)],
    ['180.00', 'Cinema', 'entertainment', 'me'],
    ['275.90', 'Supermarket run', 'groceries', String(samId)],
  ];
  for (const [amount, description, category, payer] of expenses) {
    await post('/add', { _csrf: csrf, amount, description, category, payer, date: today });
  }
}

async function capture() {
  browser = await chromium.launch();

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const desktopPage = await desktop.newPage();
  await logIn(desktopPage);
  await desktopPage.goto(`${BASE}/`);
  await desktopPage.screenshot({ path: `${images}/dashboard.png` });
  await desktopPage.goto(`${BASE}/analytics`);
  await desktopPage.screenshot({ path: `${images}/analytics.png` });
  await desktop.close();

  const mobile = await browser.newContext({
    viewport: { width: 420, height: 840 },
    deviceScaleFactor: 2,
  });
  const mobilePage = await mobile.newPage();
  await logIn(mobilePage);
  await mobilePage.goto(`${BASE}/`);
  await mobilePage.screenshot({ path: `${images}/mobile.png` });
  await mobile.close();
}

async function logIn(page) {
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="email"]', ALEX.email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.press('input[name="password"]', 'Enter');
  await page.waitForURL(`${BASE}/`);
}

try {
  await waitForHealth();
  await seed();
  await capture();
  console.log(`wrote ${images}/{dashboard,analytics,mobile}.png`);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
  await rm(tmp, { recursive: true, force: true });
}
