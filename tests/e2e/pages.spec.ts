import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser } from '@playwright/test';
import { settle, state, watch, type Who } from './helpers';

const PAGES: [string, Who][] = [
  ['overview', 'manager'], ['leads', 'vignesh'], ['call-desk', 'priya'], ['calls', 'vignesh'], ['employees', 'admin'], ['follow-ups', 'vignesh'], ['calendar', 'vignesh'], ['pipeline', 'manager'], ['quotations', 'manager'], ['customers', 'manager'], ['payments', 'manager'], ['support', 'dinesh'],
  ['campaigns', 'manager'], ['attendance', 'manager'], ['monitoring', 'vignesh'], ['quality', 'uma'], ['reports', 'manager'], ['assistant', 'meena'], ['communication', 'manager'], ['settings', 'admin'], ['audit-logs', 'admin'], ['profile', 'meena'],
];
const SIZES: [number, number][] = [[1920, 1080], [1536, 864], [1440, 900], [1366, 768], [1280, 720], [1024, 768], [768, 1024], [414, 896], [390, 844], [375, 667], [320, 568]];
const shots = process.env.SCREENSHOTS;

async function open(browser: Browser, who: Who, w: number, h: number, dark = false) {
  const ctx = await browser.newContext({ storageState: state(who), viewport: { width: w, height: h }, reducedMotion: 'reduce', serviceWorkers: dark ? 'block' : 'allow', baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' });
  // The theme belongs to the account. Only this browser is told "dark", so parallel tests with the same person are not affected.
  // Service workers are blocked here because WebKit stops passing requests to the route once the CRM's push worker controls the page.
  if (dark) await ctx.route('**/api/v1/auth/me', async (r) => { const res = await r.fetch(), me = await res.json(); await r.fulfill({ response: res, json: { ...me, user: { ...me.user, theme: 'dark' } } }); });
  return ctx;
}
/** Text cut off by its own box, or controls that lie outside the window, are bugs even when the page does not scroll sideways. */
const layout = () => {
  const out: string[] = [], over = document.documentElement.scrollWidth - innerWidth; if (over > 0) out.push(`page is ${over}px too wide`);
  for (const el of document.querySelectorAll<HTMLElement>('main button, main a, main input, main select, header button')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden' || el.closest('.sr-only')) continue;
    let p = el.parentElement, scrolls = false; while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') scrolls = true; p = p.parentElement; }
    if (!scrolls && (r.right > innerWidth + 1 || r.left < -1) && getComputedStyle(el).position !== 'absolute' && !el.closest('[aria-hidden=true]')) out.push(`outside the window: ${el.tagName} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 40)}`);
    if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'hidden' && !el.querySelector('.absolute')) out.push(`text does not fit: ${(el.textContent ?? '').slice(0, 40)}`);
  }
  // A cut-off date or time is worse than a cut-off name, because nobody can guess it.
  for (const el of document.querySelectorAll<HTMLElement>('main button[aria-label*="date:"] .truncate, main button[aria-label*="time:"] .truncate')) if (el.scrollWidth > el.clientWidth) out.push(`cut off: ${el.textContent}`);
  return out;
};
for (const [w, h] of SIZES) test(`every page fits ${w}x${h}`, async ({ browser }) => {
  test.setTimeout(240_000); if (shots) mkdirSync(`${shots}/${w}x${h}`, { recursive: true });
  const bad: string[] = [], by = new Map<Who, string[]>(); for (const [p, who] of PAGES) by.set(who, [...(by.get(who) ?? []), p]);
  for (const [who, pages] of by) {
    const ctx = await open(browser, who, w, h), page = await ctx.newPage(), problems = watch(page);
    for (const p of pages) { await page.goto(`/${p}`); await settle(page); bad.push(...(await page.evaluate(layout)).map((x) => `${p}: ${x}`), ...problems.splice(0).map((x) => `${p}: ${x}`)); if (shots) await page.screenshot({ path: `${shots}/${w}x${h}/${p}.png` }); }
    await ctx.close();
  }
  expect(bad).toEqual([]);
});
for (const dark of [false, true]) test(`accessibility, ${dark ? 'dark' : 'light'}`, async ({ browser }) => {
  test.setTimeout(240_000); const bad: string[] = []; if (shots) mkdirSync(`${shots}/dark`, { recursive: true });
  const by = new Map<Who, string[]>(); for (const [p, who] of PAGES) by.set(who, [...(by.get(who) ?? []), p]);
  for (const [who, pages] of by) {
    const ctx = await open(browser, who, 1366, 768, dark), page = await ctx.newPage();
    for (const p of pages) {
      await page.goto(`/${p}`); await settle(page); if (dark) { expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true); if (shots) await page.screenshot({ path: `${shots}/dark/${p}.png` }); }
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of violations) bad.push(`${p}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.html.slice(0, 160)).join(' | ')} ${v.nodes[0]!.any[0]?.message ?? ''}`);
    }
    await ctx.close();
  }
  expect(bad).toEqual([]);
});
