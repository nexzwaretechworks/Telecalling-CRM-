import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { env } from '@nexzware/config';
import { createPrisma } from '@nexzware/database';

/** Every run gets its own empty database with the real migrations. Your development data is never touched. */
export default async function setup(project: TestProject) {
  const base = new URL(process.env.TEST_DATABASE_URL ?? env().DATABASE_URL), name = `nexzware_test_${Date.now()}`, url = new URL(base);
  url.pathname = `/${name}`;
  const admin = createPrisma(base.toString());
  await admin.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  execFileSync('npx', ['--no-install', 'prisma', 'migrate', 'deploy'], { cwd: path.resolve(__dirname, '../../packages/database'), env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe', shell: process.platform === 'win32' });
  project.provide('databaseUrl', url.toString());
  return async () => {
    for (const { datname } of await admin.$queryRawUnsafe<{ datname: string }[]>(`SELECT datname FROM pg_database WHERE datname LIKE '${name}%'`)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${datname} WITH (FORCE)`);
    await admin.$disconnect(); };
}
declare module 'vitest' { export interface ProvidedContext { databaseUrl: string } }
