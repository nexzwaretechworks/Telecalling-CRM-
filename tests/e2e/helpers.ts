import type { Page } from '@playwright/test';

export const PEOPLE = ['admin', 'manager', 'vignesh', 'priya', 'aravind', 'uma', 'dinesh', 'meena'] as const;
export type Who = (typeof PEOPLE)[number];
export const state = (who: Who) => `test-results/.auth/${who}.json`;
/** Collects anything a user would call broken: script errors, console errors and failed requests. */
export function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`script: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  return problems;
}
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForFunction(() => !document.querySelector('main .animate-pulse'), null, { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(350);
}
