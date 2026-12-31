#!/usr/bin/env node
/**
 * Starts the built API, worker and web server with NODE_ENV=production, after checking the configuration.
 * On the VPS the Docker stack (docker-compose.prod.yml) is the supported way; this is for a server without Docker.
 * Run "npm run build" and "npm run db:migrate" first.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* variables may come from the environment */ }
process.env.NODE_ENV = 'production';
const { parseEnv } = await import('../packages/config/dist/index.js');
try { parseEnv(process.env); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exit(1); }
for (const f of ['apps/api/dist/main.js', 'apps/worker/dist/main.js', 'apps/web/.next/BUILD_ID']) {
  if (!fs.existsSync(path.join(root, f))) { console.error(`Missing ${f}. Run "npm run build" first.`); process.exit(1); }
}
if (!process.env.APP_URL?.startsWith('https://')) console.warn('Warning: APP_URL is not https://. Session cookies are marked Secure in production and need HTTPS.');
const p = spawn('npm', ['start'], { cwd: root, stdio: 'inherit', shell: true, env: process.env });
p.on('exit', (code) => process.exit(code ?? 1));
