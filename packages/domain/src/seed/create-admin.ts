import { env } from '@nexzware/config';
import { createPrisma } from '@nexzware/database';
import { password as passwordRule, z } from '@nexzware/validation';
import { hashPassword } from '../auth';
import { createOrganization } from './base';

/**
 * Creates the organization and its first Super Admin on an empty production database. Refuses to run a second time.
 *   ADMIN_EMAIL=you@company.com ADMIN_NAME="Your Name" npm run create-admin
 * The password is asked for on the terminal (hidden, typed twice), so it never appears in shell history or the process list.
 * ADMIN_PASSWORD is still read when set, for automated installs.
 */
function ask(question: string, hidden: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY) { reject(new Error('No terminal to type the password in. Run the command with -it (docker compose run --rm -it ...), or set ADMIN_PASSWORD.')); return; }
    process.stdout.write(question);
    let value = '';
    input.setRawMode(hidden); input.resume(); input.setEncoding('utf8');
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') { input.setRawMode(false); input.pause(); input.off('data', onData); process.stdout.write('\n'); resolve(value); return; }
        if (c === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1); else value += c;
      }
    };
    input.on('data', onData);
  });
}

async function readPassword(): Promise<string> {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  for (;;) {
    const first = await ask('Password for the administrator (at least 10 characters, letters and a number): ', true);
    const check = passwordRule.safeParse(first);
    if (!check.success) { console.log(`  ${check.error.issues[0]?.message ?? 'Not accepted'}. Try again.`); continue; }
    if ((await ask('Type it again: ', true)) === first) return first;
    console.log('  The two passwords differ. Try again.');
  }
}

async function main() {
  const mail = z.email().safeParse((process.env.ADMIN_EMAIL ?? '').trim());
  if (!mail.success) throw new Error('Set ADMIN_EMAIL to the administrator\'s email address, for example -e ADMIN_EMAIL=you@company.com');
  const prisma = createPrisma(env().DATABASE_URL);
  try {
    if (await prisma.organization.findFirst()) throw new Error('An organization already exists. Add users from the Employees page.');
    const pass = passwordRule.safeParse(await readPassword());
    if (!pass.success) throw new Error(`Password not accepted: ${pass.error.issues[0]?.message ?? 'too weak'}`);
    const email = mail.data.toLowerCase();
    const { org, roles } = await createOrganization(prisma, { name: 'Nexzware', slug: 'nexzware', website: 'https://nexzware.com/', phone: '+91 97910 70214', email: 'hello@nexzware.com', address: '32/20, Railway Colony 3rd Street, Aminjikarai, Chennai 600 029, India' });
    const u = await prisma.user.create({ data: { organizationId: org.id, roleId: roles.SUPER_ADMIN, email, name: process.env.ADMIN_NAME?.trim() || 'Administrator', passwordHash: await hashPassword(pass.data) } });
    await prisma.employee.create({ data: { organizationId: org.id, userId: u.id, code: 'EMP-00001' } });
    await prisma.counter.create({ data: { organizationId: org.id, key: 'employee', value: 1 } });
    console.log(`Organization and administrator ${email} created. Sign in at ${env().APP_URL}`);
  } finally { await prisma.$disconnect(); }
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
