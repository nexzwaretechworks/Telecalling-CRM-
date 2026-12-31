import { expect, test, type Page } from '@playwright/test';
import { settle, state, watch } from './helpers';

/** Every <img> on the page has loaded. */
async function noBrokenImages(page: Page) {
  const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && getComputedStyle(i).display !== 'none').map((i) => i.src));
  expect(broken).toEqual([]);
}

test.describe('branding before sign-in', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('sign-in page shows the Telecalling CRM logo, title, icons and credit', async ({ page, request }) => {
    const problems = watch(page); await page.goto('/login'); await settle(page);
    await expect(page).toHaveTitle(/Telecalling CRM/);
    await expect(page.getByRole('img', { name: 'Telecalling CRM' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible(); await expect(page.getByText('Sign in to your account')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Contact Support' })).toHaveAttribute('href', /^mailto:hello@nexzware\.com/);
    const footer = page.locator('footer'); await expect(footer).toContainText(`© ${new Date().getFullYear()} Telecalling CRM. All rights reserved.`);
    await expect(footer.getByRole('link', { name: 'Nexzware' })).toHaveAttribute('href', 'https://nexzware.com/'); await expect(footer.getByRole('link', { name: 'Nexzware' })).toHaveAttribute('target', '_blank');
    await expect(page.locator('link[rel="icon"][href*="favicon-32"]')).toHaveCount(1);
    await expect(page.getByText(/Nexzware Connect/)).toHaveCount(0);
    const m = await (await request.get('/manifest.webmanifest')).json() as { name: string; icons: { src: string }[] };
    expect(m.name).toBe('Telecalling CRM');
    for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
    await noBrokenImages(page); expect(problems).toEqual([]);
  });

  for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1366, 768], [1440, 900], [1920, 1080]] as const) test(`sign-in page fits a ${w}x${h} screen`, async ({ page }) => {
    const problems = watch(page); await page.setViewportSize({ width: w, height: h }); await page.goto('/login'); await settle(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    // The background never covers the form: the button in the middle of the card receives the click point.
    const box = (await page.getByRole('button', { name: 'Sign In', exact: true }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(w);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.textContent, [box.x + box.width / 2, box.y + box.height / 2])).toBe('Sign In');
    await expect(page.getByRole('link', { name: 'Contact Support' })).toBeVisible();
    await noBrokenImages(page); expect(problems).toEqual([]);
  });

  test('sign-in background stays still for reduced motion', async ({ page }) => {
    const problems = watch(page); await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/login'); await settle(page); await page.waitForTimeout(1500);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /animation/ })).toHaveCount(0);
    expect(await page.locator('picture img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    expect(problems).toEqual([]);
  });
});

test.describe('branding inside the app', () => {
  test.use({ storageState: state('admin') });
  for (const dark of [false, true]) test(`sidebar logo expanded and collapsed, ${dark ? 'dark' : 'light'}`, async ({ page }) => {
    const problems = watch(page); await page.goto('/overview'); await settle(page);
    await page.evaluate((d) => document.documentElement.classList.toggle('dark', d), dark); // the theme normally comes from the profile
    await expect(page).toHaveTitle(/· Telecalling CRM$/);
    const side = page.getByRole('complementary');
    const logo = side.getByRole('img', { name: 'Telecalling CRM' }); await expect(logo).toBeVisible();
    expect(await logo.getAttribute('src')).toContain(dark ? 'logo-dark' : 'telecalling-crm-logo.png');
    const footer = page.locator('footer');
    await expect(footer).toContainText(`© ${new Date().getFullYear()} Telecalling CRM. All rights reserved.`);
    await expect(footer).toContainText(/Developed by Nexzware\s*·\s*Contact support/); await expect(footer).not.toContainText(/Tech ?Works/i);
    await expect(footer.getByRole('link', { name: 'Nexzware', exact: true })).toHaveAttribute('href', 'https://nexzware.com/');
    await expect(footer.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/contact');
    await noBrokenImages(page);
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(side.locator('img[src*="telecalling-crm-icon"]')).toBeVisible();
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    expect(problems).toEqual([]);
  });
  test('phone header shows the icon', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/overview'); await settle(page);
    await expect(page.getByRole('link', { name: 'Telecalling CRM, dashboard' }).locator('img[src*="telecalling-crm-icon"]')).toBeVisible();
    await noBrokenImages(page);
  });
});
