import { env } from '@nexzware/config';
import { createPrisma } from '@nexzware/database';
import { password as passwordRule, z } from '@nexzware/validation';
import { hashPassword } from '../auth';
import { createOrganization } from './base';

/** First run in production: ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_NAME=... npm run create-admin */
async function main() {
  const email = z.email().parse(process.env.ADMIN_EMAIL).toLowerCase(), pass = passwordRule.parse(process.env.ADMIN_PASSWORD), prisma = createPrisma(env().DATABASE_URL);
  if (await prisma.organization.findFirst()) throw new Error('An organization already exists. Add users from the Employees page.');
  const { org, roles } = await createOrganization(prisma, { name: 'Nexzware', slug: 'nexzware', website: 'https://nexzware.com/', phone: '+91 97910 70214', email: 'hello@nexzware.com', address: '32/20, Railway Colony 3rd Street, Aminjikarai, Chennai 600 029, India' });
  const u = await prisma.user.create({ data: { organizationId: org.id, roleId: roles.SUPER_ADMIN, email, name: process.env.ADMIN_NAME ?? 'Administrator', passwordHash: await hashPassword(pass) } });
  await prisma.employee.create({ data: { organizationId: org.id, userId: u.id, code: 'EMP-00001' } });
  await prisma.counter.create({ data: { organizationId: org.id, key: 'employee', value: 1 } });
  console.log(`Organization and administrator ${email} created.`);
  await prisma.$disconnect();
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
