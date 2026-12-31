import { createDeps, org } from '@nexzware/domain';
import { createApp } from './app';

async function main() {
  await org.applyStoredIntegrations();
  const rt = createDeps(), app = await createApp(rt);
  await app.listen(rt.deps.env.API_PORT);
  console.log(`API ready on ${rt.deps.env.API_URL} (telephony: ${rt.deps.telephony.name}${rt.deps.telephony.isSimulated ? ', DEMO MODE' : ''})`);
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
