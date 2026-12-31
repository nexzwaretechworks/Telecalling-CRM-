import { expect, test, type Page } from '@playwright/test';
import { settle, state, watch } from './helpers';

test.use({ storageState: state('admin') });
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const phone = () => `+91 1${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

/** Calls the API as the signed-in browser, with its CSRF token. */
async function apiAs(page: Page) {
  const me = await (await page.request.get('/api/v1/auth/me')).json() as { csrfToken: string; user: { id: string } };
  const call = async <T>(method: 'get' | 'post' | 'delete', path: string, data?: object) => {
    const r = await page.request.fetch(`/api/v1/${path}`, { method, data, headers: { 'X-CSRF-Token': me.csrfToken } });
    if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
    return r.json() as Promise<T>;
  };
  return { me, call };
}
/** Ends any call left over from an earlier run, so each test starts clean. */
async function clearCalls(api: Awaited<ReturnType<typeof apiAs>>) {
  const { call: c } = await api.call<{ call: { id: string; state: string } | null }>('get', 'calls/active');
  if (!c) return;
  if (c.state !== 'AFTER_CALL_WORK') await api.call('post', `calls/${c.id}/end`).catch(() => {});
  await api.call('post', `calls/${c.id}/dismiss`).catch(() => {});
}
async function endedCall(page: Page) {
  const api = await apiAs(page); await clearCalls(api);
  const lead = await api.call<{ id: string }>('post', 'leads', { name: `Bar test ${uid()}`, phone: phone(), assignedToId: api.me.user.id });
  const { id } = await api.call<{ id: string }>('post', 'calls', { leadId: lead.id, idempotencyKey: `bar-${uid()}`, scenario: 'answer' });
  await expect.poll(async () => (await api.call<{ call: { state: string } | null }>('get', 'calls/active')).call?.state, { timeout: 30_000 }).toBe('CONNECTED');
  await api.call('post', `calls/${id}/end`);
  return { api, leadId: lead.id, callId: id };
}

test.describe.serial('call status bar', () => {
  test('disappears when the enquiry is deleted, and stays gone after reload and navigation', async ({ page }) => {
    const problems = watch(page);
    await page.goto('/overview'); await settle(page);
    const { api, leadId } = await endedCall(page);
    const bar = page.getByRole('region', { name: 'Current call' });
    await page.reload(); await settle(page);
    await expect(bar).toContainText('Call ended');
    await api.call('post', 'leads/delete', { leadIds: [leadId] });
    await expect(bar).toBeHidden({ timeout: 20_000 }); // realtime event or the next poll
    await page.reload(); await settle(page); await expect(bar).toBeHidden();
    for (const path of ['/leads', '/follow-ups', '/calendar', '/courses', '/employees', '/reports', '/overview']) { await page.goto(path); await settle(page); await expect(bar).toBeHidden(); }
    expect(problems.filter((p) => !/ 40[49] /.test(p))).toEqual([]);
  });
  test('can be closed with the X button after confirming', async ({ page }) => {
    await page.goto('/overview'); await settle(page);
    await endedCall(page);
    await page.reload(); await settle(page);
    const bar = page.getByRole('region', { name: 'Current call' });
    await expect(bar).toContainText('Call ended');
    await bar.getByRole('button', { name: 'Close ended call' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close call' }).click();
    await expect(bar).toBeHidden();
    await page.reload(); await settle(page); await expect(bar).toBeHidden();
  });
});

test.describe('products and services', () => {
  test('admin adds, edits, deactivates and deletes a product', async ({ page }) => {
    const problems = watch(page), name = `E2E Product ${uid()}`;
    await page.goto('/courses'); await settle(page);
    await expect(page.getByRole('button', { name: 'Add Product' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Service' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Add Product' }).first().click();
    const d = page.getByRole('dialog');
    await d.getByRole('button', { name: 'Save' }).click();
    await expect(d.getByText('Enter a name')).toBeVisible(); // inline validation, nothing sent
    await d.getByLabel(/Product \/ Service name/).fill(name); await d.getByLabel('Code').fill(`E2E-${uid()}`); await d.getByLabel('Category').fill('E2E'); await d.getByLabel('Price (₹)').fill('1250');
    await d.getByRole('button', { name: 'Save' }).click(); await expect(d).toBeHidden();
    await page.getByRole('searchbox').or(page.getByPlaceholder('Name, code or category')).first().fill(name); await settle(page);
    const row = page.getByRole('row', { name: new RegExp(name) });
    await expect(row).toContainText('Product'); await expect(row).toContainText('Active');
    await row.getByRole('button', { name: `Edit ${name}` }).click();
    await expect(d.getByLabel(/Product \/ Service name/)).toHaveValue(name); // pre-filled
    await d.getByLabel('Price (₹)').fill('1500'); await d.getByRole('button', { name: 'Update' }).click(); await expect(d).toBeHidden();
    await expect(row).toContainText('1,500');
    await row.getByRole('button', { name: `Deactivate ${name}` }).click(); await expect(row).toContainText('Inactive');
    await page.reload(); await settle(page); await page.getByPlaceholder('Name, code or category').fill(name); await settle(page);
    await expect(row).toContainText('Inactive'); // persisted
    await row.getByRole('button', { name: `Delete ${name}` }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(row).toBeHidden();
    expect(problems).toEqual([]);
  });
});

test.describe('employees', () => {
  test('admin sees Add employee and a visible edit button, and can open a profile', async ({ page }) => {
    const problems = watch(page);
    await page.goto('/employees'); await settle(page);
    await expect(page.getByRole('button', { name: 'Add employee' })).toBeVisible();
    const editButtons = page.getByRole('button', { name: /^Edit / });
    await expect(editButtons.first()).toBeVisible();
    await editButtons.first().click();
    await expect(page.getByRole('dialog').getByLabel('Full name')).not.toHaveValue('');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: /More actions for/ }).first().click();
    await page.getByRole('menuitem', { name: 'View profile' }).click();
    await expect(page.getByRole('dialog')).toContainText('Employee ID');
    expect(problems).toEqual([]);
  });
});

test.describe('layout at every screen size', () => {
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844], [360, 800], [320, 568]] as const) {
    test(`${width}x${height}: admin buttons visible, no sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const [path, button] of [['/courses', 'Add Product'], ['/employees', 'Add employee']] as const) {
        await page.goto(path); await settle(page);
        const b = page.getByRole('button', { name: button }).first();
        await expect(b).toBeVisible(); await expect(b).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      }
    });
  }
});
