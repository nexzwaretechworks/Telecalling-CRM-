import path from 'node:path';
import { defineConfig } from 'prisma/config';

for (const file of [path.join(__dirname, '../../.env')]) {
  try { process.loadEnvFile(file); } catch { /* no .env: use the process environment */ }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'postgresql://nexzware:nexzware@localhost:5432/nexzware_crm' },
});
