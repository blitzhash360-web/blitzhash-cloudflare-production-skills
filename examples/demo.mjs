// Try the CLI with zero setup: runs against a local MOCK Cloudflare API with fake demo data.
// Nothing here talks to Cloudflare. Usage: npm run demo  (or: cf-skills demo)
import { fileURLToPath } from 'node:url';
import { startMock, loadFixture, TEST_TOKEN } from '../test/mock-cloudflare.mjs';

export async function runDemo(main, step = 'all') {
  const mock = await startMock(loadFixture('risky-zone.json'));
  const env = {
    CLOUDFLARE_API_TOKEN: TEST_TOKEN,
    CLOUDFLARE_API_BASE: mock.base,
    CF_SKILLS_DNS_FIXTURE: fileURLToPath(new URL('../test/fixtures/dns-resolver.json', import.meta.url)),
    CLOUDFLARE_ZONE_ID: '00000000000000000000000000000001',
  };
  const run = async (args) => {
    console.log(`\n$ cf-skills ${args.join(' ')}`);
    await main(args, { env, isTTY: false });
  };
  try {
    if (step === 'all' || step === 'audit') await run(['audit', '--zone', 'demo-founder-app.example']);
    if (step === 'all' || step === 'dry-run') await run(['waf', 'add', '--zone', 'demo-founder-app.example', '--template', 'block-sensitive-files']);
    if (step === 'all' || step === 'ratelimit') await run(['ratelimit', 'add', '--zone', 'demo-founder-app.example', '--template', 'protect-login']);
    if (step === 'all') console.log('\n(Demo data. Requests went to a local mock, not to Cloudflare.)');
  } finally {
    await mock.close();
  }
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { main } = await import('../bin/cf-skills.mjs');
  await runDemo(main, process.argv[2] || 'all');
}
