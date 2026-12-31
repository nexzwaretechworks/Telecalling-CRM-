import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle, state, watch } from './helpers';

// The enquiry CRM workflows (tests 1-17, plus the universal Quick Add drawer), clicked through in a browser. Reminder timing (5, 6, 8), restarts (14)
// and access between teams (13) are checked to the minute in tests/integration; backups (17) by infrastructure/scripts/restore.sh.
const phone = () => `+91 1${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const tag = () => Math.random().toString(36).slice(2, 7);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 300 200]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n171\n%%EOF\n');

/** API calls made as the signed-in user, with the CSRF token the web app would send. */
async function asApi(r: APIRequestContext) {
  const me = await (await r.get('/api/v1/auth/me')).json() as { csrfToken: string };
  const h = { 'X-CSRF-Token': me.csrfToken };
  return {
    get: async <T,>(p: string) => { const x = await r.get(`/api/v1/${p}`); expect(x.ok(), `${p}: ${await x.text()}`).toBe(true); return await x.json() as T; },
    post: async <T,>(p: string, data: unknown) => { const x = await r.post(`/api/v1/${p}`, { data, headers: h }); expect(x.ok(), `${p}: ${await x.text()}`).toBe(true); return await x.json() as T; },
  };
}
async function quickAdd(page: Page, name: string, mobile: string) {
  await page.keyboard.press('Alt+e'); const d = page.getByRole('dialog', { name: 'Quick Add Enquiry' }); await expect(d).toBeVisible();
  await d.getByLabel(/^Full Name/).fill(name); await d.getByLabel(/^Mobile Number/).fill(mobile);
  await d.getByLabel('Enquiry Type').selectOption({ label: 'Product Enquiry' });
  await d.getByLabel('Product / Service Interested In').selectOption({ label: 'Premium Package' });
  await d.getByRole('button', { name: 'Save', exact: true }).click(); return d;
}

test.describe('administrator', () => {
  test.use({ storageState: state('admin') });
  test('1: creates a telecaller and assigns an enquiry, and the telecaller sees it', async ({ page, browser }) => {
    const api = await asApi(page.request), t = tag();
    const roles = await api.get<{ id: string; key: string }[]>('roles'), counsellor = roles.find((r) => r.key === 'TELECALLER')!;
    const email = `counsellor-${t}@demo.nexzware.local`;
    const emp = await api.post<{ id: string }>('employees', { name: `Telecaller ${t}`, email, roleId: counsellor.id, password: 'Counsel@2026x' });
    const userId = emp.id;
    const lead = await api.post<{ id: string }>('leads', { name: `Assigned Customer ${t}`, phone: phone() });
    await api.post('leads/assign', { leadIds: [lead.id], method: 'MANUAL', userId });
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } }), p = await ctx.newPage();
    await p.goto('/login'); await p.getByLabel(/Email/).fill(email); await p.getByLabel('Password', { exact: true }).fill('Counsel@2026x'); await p.getByRole('button', { name: /^Sign in/i }).click();
    await expect(p).toHaveURL(/overview/); await p.goto('/leads'); await settle(p); await expect(p.getByRole('row', { name: new RegExp(`Assigned Customer ${t}`) })).toBeVisible();
    await ctx.close();
  });
});

test.describe('telecaller', () => {
  test.use({ storageState: state('priya') });
  test('2-4, 7, 8, 10, 16: quick enquiry, notes, follow-up, document, duplicate', async ({ page }) => {
    const problems = watch(page), t = tag(), name = `Customer ${t}`, mobile = phone();
    await page.goto('/overview'); await settle(page);

    // 2: quick entry with name, mobile, enquiry type and product
    await quickAdd(page, name, mobile);
    const toast = page.getByText(new RegExp(`Enquiry ENQ-\\d+ saved for ${name}`)); await expect(toast).toBeVisible();
    await page.getByRole('button', { name: 'Open' }).first().click(); await expect(page).toHaveURL(/\/leads\/[0-9a-f-]+/); await settle(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);

    // 16: the same mobile again shows the existing customer and changes nothing
    await quickAdd(page, `Someone ${t}`, mobile);
    const dupe = page.getByRole('dialog').getByRole('alert'); await expect(dupe).toContainText(`${name}`); await expect(dupe).toContainText('is already registered');
    page.once('dialog', (x) => void x.accept()); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog', { name: 'Quick Add Enquiry' })).toBeHidden();

    // 3: conversation notes
    await page.getByRole('tab', { name: 'Notes & History' }).click();
    await page.getByLabel('Note', { exact: true }).fill(`Asked about bulk pricing ${t}`); await page.getByRole('button', { name: 'Add note' }).last().click();
    await expect(page.getByText(`Asked about bulk pricing ${t}`).first()).toBeVisible();

    // 4: schedule a callback, 7: reschedule it, 8: complete it
    await page.getByRole('tab', { name: 'Follow-ups' }).click(); await page.getByRole('button', { name: 'Schedule' }).click();
    let d = page.getByRole('dialog', { name: 'Schedule follow-up' }); await d.getByRole('group', { name: 'Quick follow-up times' }).getByRole('button', { name: 'Tomorrow' }).click();
    await d.getByRole('button', { name: 'Save follow-up' }).click(); await expect(d).toBeHidden();
    await page.getByRole('button', { name: 'Reschedule' }).first().click(); d = page.getByRole('dialog', { name: 'Reschedule follow-up' });
    await d.getByLabel('Reason').fill('Customer asked for a later time'); await d.getByRole('button', { name: 'Reschedule' }).click(); await expect(page.getByText('Follow-up rescheduled')).toBeVisible();
    await page.getByRole('button', { name: 'Complete' }).first().click(); d = page.getByRole('dialog', { name: 'Complete follow-up' });
    await d.getByLabel('Outcome').selectOption('INTERESTED').catch(async () => { await d.getByRole('radio', { name: 'Interested' }).first().click(); });
    const next = d.getByLabel('Schedule the next follow-up'); if (await next.isChecked().catch(() => false)) await next.uncheck();
    await d.getByRole('button', { name: /^(Complete|Save)/ }).last().click(); await expect(d).toBeHidden();

    // 10: upload, preview and download a PDF
    await page.getByRole('tab', { name: 'Documents' }).click();
    await page.getByLabel('Choose files').setInputFiles({ name: `brochure-${t}.pdf`, mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByText(`brochure-${t}.pdf uploaded`)).toBeVisible();
    await page.getByRole('button', { name: `Preview brochure-${t}.pdf` }).click(); await expect(page.getByRole('dialog').locator('iframe, embed, object, img').first()).toBeVisible(); await page.keyboard.press('Escape');
    const dl = page.waitForEvent('download'); await page.getByRole('link', { name: `Download brochure-${t}.pdf` }).click(); expect((await dl).suggestedFilename()).toMatch(/\.pdf$/);

    expect(problems.filter((p) => !p.startsWith('409') && !p.includes('status of 409'))).toEqual([]);
  });

  test('Quick Add: typed product, more details, draft recovery and a one-line footer', async ({ page }) => {
    const problems = watch(page), t = tag(), name = `Draft Customer ${t}`;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/overview'); await settle(page);
    await page.keyboard.press('Alt+e'); let d = page.getByRole('dialog', { name: 'Quick Add Enquiry' }); await expect(d).toBeVisible();
    // The four actions sit on one line, with Save as the primary button.
    const boxes = await Promise.all(['Cancel', 'Save & Add Another', 'Save & Schedule Follow-up', 'Save'].map((n) => d.getByRole('button', { name: n, exact: true }).boundingBox()));
    expect(new Set(boxes.map((b) => Math.round(b!.y))).size).toBe(1);
    await d.getByLabel(/^Full Name/).fill(name); await d.getByLabel(/^Mobile Number/).fill(phone());
    await d.getByLabel('Product / Service Interested In').selectOption({ label: 'Other (type it)' });
    await d.getByLabel(/^Product or service/).fill(`Solar inverter ${t}`);
    await d.getByLabel('Enquiry Notes').fill(`Needs 3 kW for a shop ${t}`);
    await d.getByRole('button', { name: 'More Details' }).click();
    await d.getByLabel('Company Name').fill(`Shop ${t}`); await d.getByLabel('PIN Code').fill('600029'); await d.getByLabel('Tags').fill('Solar, Shop');
    // Leaving the page keeps a draft for this employee; opening the drawer again restores it.
    await page.waitForTimeout(700); await page.reload(); await settle(page);
    await page.keyboard.press('Alt+e'); d = page.getByRole('dialog', { name: 'Quick Add Enquiry' });
    await expect(d.getByRole('status')).toContainText('restored'); await expect(d.getByLabel(/^Full Name/)).toHaveValue(name);
    await expect(d.getByLabel(/^Product or service/)).toHaveValue(`Solar inverter ${t}`);
    await d.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText(new RegExp(`saved for ${name}`))).toBeVisible();
    // A saved enquiry clears the draft.
    await page.keyboard.press('Alt+e'); d = page.getByRole('dialog', { name: 'Quick Add Enquiry' }); await expect(d.getByLabel(/^Full Name/)).toHaveValue('');
    await expect(d.getByRole('status')).toHaveCount(0); await page.keyboard.press('Escape');
    const api = await asApi(page.request), found = await api.get<{ items: { customProduct: string; pincode: string; tags: string[] }[] }>(`leads?search=${encodeURIComponent(name)}`);
    expect(found.items[0]).toMatchObject({ customProduct: `Solar inverter ${t}`, pincode: '600029', tags: ['solar', 'shop'] });
    expect(problems).toEqual([]);
  });
  test('Quick Add fits a phone screen without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/overview'); await settle(page);
    await page.keyboard.press('Alt+e'); const d = page.getByRole('dialog', { name: 'Quick Add Enquiry' }); await expect(d).toBeVisible();
    await d.getByRole('button', { name: 'More Details' }).click();
    expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const save = await d.getByRole('button', { name: 'Save', exact: true }).boundingBox(), dlg = await d.boundingBox();
    expect(save!.width).toBeGreaterThan(dlg!.width * 0.8); // Save spans the footer on a phone.
  });
});

test.describe('team leader', () => {
  test.use({ storageState: state('vignesh') });
  test('11: exports enquiries to CSV, Excel and PDF', async ({ page }) => {
    await page.goto('/leads'); await settle(page);
    for (const [item, ext] of [['CSV', 'csv'], ['Excel (.xlsx)', 'xlsx'], ['PDF', 'pdf']] as const) {
      await page.getByRole('button', { name: 'Export' }).click(); const dl = page.waitForEvent('download'); await page.getByRole('menuitem', { name: item }).click();
      const f = await dl; expect(f.suggestedFilename()).toMatch(new RegExp(`^enquiries-.*\\.${ext}$`));
    }
  });
  test('9: imports a CSV, reporting the invalid row', async ({ page }) => {
    const t = tag(), csv = `Full Name,Mobile Number,Product / Service,Enquiry Type\nImport One ${t},${phone()},Premium Package,Sales Enquiry\nImport Two ${t},${phone()},Garden maintenance,Service Enquiry\nNo Number ${t},,Premium Package,\n`;
    await page.goto('/leads'); await settle(page); await page.getByRole('button', { name: 'Import' }).click();
    const d = page.getByRole('dialog'); await d.locator('input[type=file]').setInputFiles({ name: `import-${t}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(d).toContainText('Valid 2'); await expect(d).toContainText('Invalid 1'); await expect(d).toContainText('Phone is missing'); await d.getByRole('button', { name: 'Import 2 enquiries' }).click();
    await expect(page.getByText(/2 (enquiries|leads|students)? ?(imported|added|created)/i).first()).toBeVisible();
  });
});

test.describe('management', () => {
  test.use({ storageState: state('manager') });
  // With the standard roles, Management and Sales Executive confirm conversions (permission "Move and edit conversions").
  test('12: converts an enquiry', async ({ page }) => {
    const api = await asApi(page.request), t = tag(), name = `Buying Customer ${t}`;
    const courses = await api.get<{ items?: { id: string; name: string }[] } | { id: string; name: string }[]>('services'), list = Array.isArray(courses) ? courses : courses.items ?? [];
    const l = await api.post<{ id: string }>('leads', { name, phone: phone(), serviceId: list.find((x) => x.name === 'Premium Package')?.id });
    await page.goto(`/leads/${l.id}`); await settle(page);
    await page.getByRole('button', { name: 'Mark as converted' }).first().click(); const d = page.getByRole('dialog').last();
    await d.getByLabel('Agreed amount').fill('40000'); await d.getByLabel('Amount paid').fill('10000'); await d.getByRole('button', { name: 'Confirm conversion' }).click();
    await expect(page.getByText(/Converted/).first()).toBeVisible();
    await page.goto('/admissions'); await settle(page); await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText(/Partially paid|30,000/i);
  });
});

test.describe('access', () => {
  test.use({ storageState: state('meena') });
  test('13: a telecaller cannot open a customer of another telecaller', async ({ page }) => {
    const api = await asApi(page.request), mine = await api.get<{ items: { id: string }[] }>('leads?pageSize=200');
    const admin = await page.context().browser()!.newContext({ storageState: state('admin') }), all = await (await asApi(admin.request)).get<{ items: { id: string; assignedTo?: { id: string } | null }[] }>('leads?pageSize=200');
    const other = all.items.find((l) => !mine.items.some((m) => m.id === l.id)); expect(other).toBeTruthy(); await admin.close();
    const r = await page.request.get(`/api/v1/leads/${other!.id}`); expect([403, 404]).toContain(r.status());
    await page.goto(`/leads/${other!.id}`); await expect(page.getByText(/not found|do not have access|cannot be found/i).first()).toBeVisible();
  });
});
