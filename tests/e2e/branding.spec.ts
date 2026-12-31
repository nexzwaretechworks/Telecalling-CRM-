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
    await expect(page.locator('footer')).toContainText('Developed by Nexzware TechWorks');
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
