import { expect, test } from '@playwright/test';
import { PEOPLE, state } from './helpers';

for (const who of PEOPLE) test(`sign in as ${who}`, async ({ request }) => {
  const r = await request.post('/api/v1/auth/login', { data: { email: `${who}@demo.nexzware.local`, password: process.env.DEMO_PASSWORD ?? 'Nexzware@123' } });
  expect(r.ok()).toBe(true); await request.storageState({ path: state(who) });
});
