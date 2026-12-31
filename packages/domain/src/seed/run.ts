import { env } from '@nexzware/config';
import { createPrisma } from '@nexzware/database';
import { DEMO_PASSWORD, seedDatabase } from './seed';

async function main() {
  const e = env();
  if (e.NODE_ENV === 'production') throw new Error('Demo data cannot be loaded in production. Use "npm run create-admin" instead (see docs/DEPLOYMENT.md).');
  const prisma = createPrisma(e.DATABASE_URL);
  if (await prisma.organization.findFirst()) { console.log('The database already has data, so nothing was changed. Run "npm run db:reset" first to start again.'); await prisma.$disconnect(); return; }
  const n = await seedDatabase(prisma, new Date());
  console.log('Demo data created:', n);
  console.log(`Sign in at ${e.APP_URL} with priya@demo.nexzware.local and the password ${DEMO_PASSWORD}, or pick a role on the sign-in page.`);
  await prisma.$disconnect();
}
main().catch((e: unknown) => { console.error(e); process.exit(1); });
