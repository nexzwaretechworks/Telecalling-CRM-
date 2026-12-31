import { expect, test } from '@playwright/test';
import { settle, state, watch, type Who } from './helpers';

const phone = () => `+91 1${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const as = (who: Who) => test.use({ storageState: state(who) });

test.describe('signing in', () => {
  test('wrong password, demo account, sign out', async ({ page }) => {
    await page.goto('/leads'); await expect(page).toHaveURL(/login/);
    await page.getByLabel('Email').fill('priya@demo.nexzware.local'); await page.getByLabel('Password', { exact: true }).fill('wrong'); await page.getByRole('button', { name: 'Sign In', exact: true }).click(); await expect(page.locator('form').getByRole('alert')).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill('Nexzware@123'); await page.getByRole('button', { name: 'Sign In', exact: true }).click(); await expect(page).toHaveURL(/\/leads/);
    await page.getByRole('button', { name: /Account menu/ }).click(); await page.getByRole('menuitem', { name: 'Sign out' }).click(); await expect(page).toHaveURL(/login/);
  });
});
test.describe('telecaller', () => {
  as('priya');
  test('calls, mutes, holds, ends and books a call back', async ({ page }) => {
    const problems = watch(page); await page.goto('/call-desk'); await settle(page);
    if (await page.getByRole('button', { name: 'End call' }).isVisible()) { await page.keyboard.press('Alt+e'); await settle(page); await page.getByRole('button', { name: 'Save and next lead' }).click(); await settle(page); } // left over from an interrupted run
    await page.getByRole('button', { name: 'Start call' }).click(); await expect(page.getByRole('button', { name: 'End call' })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('region', { name: 'Call' }).getByRole('status')).toContainText('Live call');
    await page.getByRole('button', { name: 'Mute', exact: true }).click(); await expect(page.getByRole('button', { name: 'Unmute' })).toBeVisible(); await page.getByRole('button', { name: 'Unmute' }).click();
    await page.getByRole('button', { name: 'Hold', exact: true }).click(); await page.getByRole('button', { name: 'Resume' }).click(); await expect(page.getByRole('button', { name: 'Hold', exact: true })).toBeVisible();
    await page.getByLabel('Notes').fill('Asked for a proposal'); await page.keyboard.press('Alt+e'); await expect(page.getByRole('button', { name: 'End call' })).toBeHidden();
    await expect(page.getByLabel('Notes')).toHaveValue('Asked for a proposal'); await page.getByRole('button', { name: 'Save follow-up' }).click(); await expect(page.getByText(/11:00 AM/).first()).toBeVisible();
    await page.goto('/follow-ups?view=tomorrow'); await settle(page); await page.getByRole('tab', { name: /Tomorrow/ }).click(); await expect(page.getByRole('row').nth(1)).toBeVisible();
    expect(problems).toEqual([]);
  });
  test('does not see what the role may not use', async ({ page }) => {
    await page.goto('/settings'); await expect(page.getByText('You do not have access to this page')).toBeVisible(); await page.goto('/leads'); await settle(page); await expect(page.getByRole('button', { name: 'Export' })).toHaveCount(0); await expect(page.getByRole('row').nth(1)).toContainText('X');
  });
  test('asks the assistant in Tanglish and confirms', async ({ page }) => {
    await page.goto('/assistant'); await settle(page); await page.getByPlaceholder(/Type or speak/).fill('Sanjay Raj-ku naalaikku kaalai 11 manikku callback podu'); await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /^Sanjay Raj/ }).last().click(); await expect(page.locator('main')).toContainText(/scheduled|booked/i); await page.goto('/follow-ups'); await settle(page); await page.getByRole('tab', { name: /Tomorrow/ }).click(); await expect(page.getByRole('row', { name: /Sanjay Raj/ }).first()).toContainText('11:00 AM');
  });
});
test.describe('team leader', () => {
  as('vignesh');
  test('adds an enquiry, is stopped at a duplicate, then assigns the enquiry', async ({ page }) => {
    const p = phone(), name = `Test Student ${p.slice(-5)}`; await page.goto('/leads'); await settle(page);
    const add = async (n: string) => { await page.getByRole('button', { name: 'Add enquiry' }).first().click(); const d = page.getByRole('dialog', { name: 'Quick Add Enquiry' }); await d.getByLabel(/^Full Name/).fill(n); await d.getByLabel(/^Mobile Number/).fill(p); await d.getByRole('button', { name: 'Save', exact: true }).click(); };
    await add(name); await expect(page.getByRole('dialog')).toBeHidden(); await page.goto('/leads'); await add('Someone else'); await expect(page.getByRole('dialog').getByRole('alert')).toContainText(name); page.once('dialog', (x) => void x.accept()); await page.keyboard.press('Escape');
    await page.getByPlaceholder('Name, mobile, email or ENQ ID').fill(name); await expect(page.getByRole('row')).toHaveCount(2); await settle(page); await page.getByRole('checkbox', { name: new RegExp(name) }).check(); await expect(page.getByRole('region', { name: 'Selected enquiries' })).toBeVisible();
    await page.getByRole('region', { name: 'Selected enquiries' }).getByRole('button', { name: 'Assign' }).click(); await page.getByRole('dialog').getByRole('combobox').last().selectOption({ index: 1 }); await page.getByRole('dialog').getByRole('button', { name: /^Assign/ }).click(); await expect(page.getByText(/1 (enquiry|lead) assigned/i)).toBeVisible();
    await page.getByRole('row', { name: new RegExp(name) }).getByRole('link').first().click(); await expect(page).toHaveURL(/leads\/.+/); await expect(page.getByRole('heading', { name })).toBeVisible();
  });
  test('imports a file and reviews problems first', async ({ page }) => {
    await page.goto('/leads'); await settle(page); await page.getByRole('button', { name: 'Import', exact: true }).click(); const a = phone(), b = phone();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(`Name,Phone,City\nImport One,${a},Chennai\nImport Two,${b},Salem\nImport Copy,${a},Salem\nNo Phone,12,Salem\n`) });
    await expect(page.getByRole('dialog')).toContainText('Valid 2'); await expect(page.getByRole('dialog')).toContainText(/Duplicate 1/i); await page.getByRole('dialog').getByRole('button', { name: /^Import \d+ enquir/ }).click(); await expect(page.getByText(/imported/i).first()).toBeVisible();
  });
  test('reschedules a follow-up', async ({ page }) => {
    await page.goto('/follow-ups?view=upcoming'); await settle(page); await page.getByRole('row').last().getByRole('button').first().click(); // the last upcoming one: no other test touches it const d = page.getByRole('dialog'); await d.getByRole('button', { name: 'Reschedule' }).click(); await page.getByRole('dialog').last().getByRole('button', { name: /^Time|time:/ }).first().click(); await page.getByLabel('Type a time').fill('6:45 pm'); await page.keyboard.press('Enter'); await page.getByRole('dialog').last().getByRole('button', { name: /^(Save|Reschedule)/ }).last().click(); await expect(page.getByText(/rescheduled|moved/i).first()).toBeVisible();
  });
  test('opens every item of the navigation and the search', async ({ page }) => {
    const problems = watch(page); await page.goto('/overview'); await settle(page); for (const [n, h] of [['Enquiries', 'Enquiries'], ['Follow-ups', 'Follow-ups'], ['Products & Services', 'Products & Services'], ['Conversions', 'Conversions'], ['Reports', 'Reports']]) { await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: n, exact: true }).click(); await expect(page.getByRole('heading', { level: 1 })).toContainText(h); }
    await page.keyboard.press('Control+k'); await page.getByRole('combobox', { name: /Search/ }).fill('Arun Kumar'); await page.getByRole('option').first().click(); await expect(page).toHaveURL(/(leads|students)\//); await settle(page); expect(problems).toEqual([]);
  });
});
test.describe('manager', () => {
  as('manager');
  test('opens the records behind a dashboard figure', async ({ page }) => {
    await page.goto('/overview'); await settle(page); await page.getByRole('main').getByRole('link', { name: /Today.s follow-ups/i }).first().click(); await expect(page).toHaveURL(/follow-ups/); await settle(page); await expect(page.getByRole('heading', { level: 1 })).toContainText('Follow-ups');
  });
  test('exports a report', async ({ page }) => {
    await page.goto('/reports'); await settle(page); await page.getByRole('button', { name: 'Export' }).click(); const dl = page.waitForEvent('download'); await page.getByRole('menuitem', { name: /Excel/ }).click(); expect((await dl).suggestedFilename()).toMatch(/xlsx$/);
  });
  test('refuses an impossible pipeline move and explains it', async ({ page }) => {
    await page.goto('/pipeline'); await settle(page); await page.getByRole('region', { name: 'New Enquiry' }).getByRole('button').first().click(); const d = page.getByRole('dialog'); await expect(d).toBeVisible(); await expect(d.getByRole('button').filter({ hasText: /Won/ })).toHaveCount(0);
  });
  test('records a payment', async ({ page }) => {
    await page.goto('/payments?status=ISSUED'); await settle(page); const row = page.getByRole('row').filter({ hasText: /Issued|Overdue|Partially/ }).first(); await row.getByRole('button').first().click(); const d = page.getByRole('dialog'); await d.getByRole('button', { name: /Record payment/ }).click(); const f = page.getByRole('dialog').last(); await f.getByLabel(/^Reference/).fill('UTR-E2E-1'); await f.getByRole('button', { name: /^(Record|Confirm)/ }).click(); await expect(page.getByText(/recorded/i).first()).toBeVisible();
  });
});
test.describe('administrator', () => {
  as('admin');
  test('deletes an enquiry permanently after confirming', async ({ page }) => {
    const p = phone(), name = `Delete Me ${p.slice(-5)}`; await page.goto('/leads'); await settle(page);
    await expect(page.getByText('DEMO CALLS')).toHaveCount(0);
    await page.getByRole('button', { name: 'Add enquiry' }).first().click(); const d = page.getByRole('dialog', { name: 'Quick Add Enquiry' }); await d.getByLabel(/^Full Name/).fill(name); await d.getByLabel(/^Mobile Number/).fill(p); await d.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByRole('dialog')).toBeHidden();
    await page.goto('/leads'); await page.getByPlaceholder('Name, mobile, email or ENQ ID').fill(name); await expect(page.getByRole('row')).toHaveCount(2); await settle(page); await page.getByRole('checkbox', { name: new RegExp(name) }).check();
    await page.getByRole('region', { name: 'Selected enquiries' }).getByRole('button', { name: 'Delete' }).click(); const c = page.getByRole('dialog', { name: /Delete 1 enquiry/ }); await expect(c).toContainText('cannot be undone');
    await c.getByRole('button', { name: 'Keep' }).click(); await expect(page.getByRole('row')).toHaveCount(2);
    await page.getByRole('region', { name: 'Selected enquiries' }).getByRole('button', { name: 'Delete' }).click(); await page.getByRole('dialog', { name: /Delete 1 enquiry/ }).getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.getByText('1 enquiry deleted')).toBeVisible(); await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(0);
  });
  test('changes a setting and finds it in the audit log', async ({ page }) => {
    await page.goto('/settings?tab=followUp'); await settle(page); await page.getByRole('button', { name: /Follow-ups?/ }).first().click().catch(() => {}); const i = page.locator('main input[type=number], main input[inputmode=numeric]').first(); const old = await i.inputValue(); await i.fill('20'); await page.getByRole('button', { name: 'Save changes' }).click(); await expect(page.getByText(/saved/i).first()).toBeVisible(); await i.fill(old); await page.getByRole('button', { name: 'Save changes' }).click();
    // Other browsers run tests at the same time and also write audit entries, so look among the newest few rows.
    await page.goto('/audit-logs'); await settle(page); await expect(page.locator('tbody tr').filter({ hasText: /settings/i }).first()).toBeVisible();
    expect(await page.locator('tbody tr').evaluateAll((rows) => rows.slice(0, 6).some((r) => /settings/i.test(r.textContent ?? '')))).toBe(true);
  });
  test('switches to dark and back', async ({ page }) => {
    await page.goto('/overview'); await settle(page); const flip = async (n: string) => { await page.getByRole('button', { name: /Account menu/ }).click(); await page.getByRole('menuitem', { name: n }).click(); await page.keyboard.press('Escape'); }; await flip('Dark theme'); await expect(page.locator('html')).toHaveClass(/dark/); await flip('Light theme'); await expect(page.locator('html')).not.toHaveClass(/dark/);
  });
});
