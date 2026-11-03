// Check the token works and is active, without printing it.
import { parse, EXIT, mainIfDirect } from './lib/cli.mjs';

export const meta = {
  name: 'verify-token',
  summary: 'Check that CLOUDFLARE_API_TOKEN is valid and active (prints no secrets)',
  usage: `Usage: cf-skills verify-token [--account <id>]

Calls GET /user/tokens/verify (or /accounts/<id>/tokens/verify for account-owned
tokens when --account is given). Prints status and expiry only.`,
};

export async function run(argv, ctx) {
  const { values } = parse(argv, { account: { type: 'string' } });
  if (values.help) {
    ctx.out(meta.usage);
    return EXIT.OK;
  }
  const client = ctx.client();
  const path = values.account ? `/accounts/${values.account}/tokens/verify` : '/user/tokens/verify';
  const r = await client.get(path);
  ctx.out(`Token status: ${r.status}${r.expires_on ? ` (expires ${r.expires_on})` : ' (no expiry set: consider adding one)'}`);
  return r.status === 'active' ? EXIT.OK : EXIT.ERROR;
}

await mainIfDirect(import.meta.url, { meta, run });
