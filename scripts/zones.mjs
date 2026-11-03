// Read-only domain / zone overview.
import { parse, EXIT, mainIfDirect } from './lib/cli.mjs';
import { resolveZone, UsageError } from './lib/api.mjs';

export const meta = {
  name: 'zones',
  summary: 'List your domains (zones) or show one zone overview (read-only)',
  usage: `Usage:
  cf-skills zones list [--json]
  cf-skills zones show --zone <domain|zone-id> [--json]

Read-only. "show" prints status, plan, nameservers and a DNS record summary.
Token permissions: Zone Read (+ DNS Read for the record summary).`,
};

export async function run(argv, ctx) {
  const { values, positionals } = parse(argv, {});
  const sub = positionals[0] || 'list';
  if (values.help) {
    ctx.out(meta.usage);
    return EXIT.OK;
  }
  const client = ctx.client();
  if (sub === 'list') {
    const zones = await client.paginate('/zones', {}, 50);
    if (values.json) {
      ctx.out(JSON.stringify(zones.map((z) => ({ id: z.id, name: z.name, status: z.status, plan: z.plan && z.plan.name })), null, 2));
      return EXIT.OK;
    }
    if (!zones.length) ctx.out('No zones visible to this token.');
    for (const z of zones) ctx.out(`${z.name.padEnd(32)} ${String(z.status).padEnd(10)} ${(z.plan && z.plan.name) || ''}  ${z.id}`);
    return EXIT.OK;
  }
  if (sub === 'show') {
    const zone = await resolveZone(client, values.zone || ctx.config.zone);
    const z = zone.raw;
    const records = await client.paginate(`/zones/${zone.id}/dns_records`);
    const byType = {};
    for (const r of records) byType[r.type] = (byType[r.type] || 0) + 1;
    const proxied = records.filter((r) => r.proxied).length;
    const overview = {
      id: z.id,
      name: z.name,
      status: z.status,
      plan: z.plan && z.plan.name,
      paused: Boolean(z.paused),
      name_servers: z.name_servers || [],
      dns_records: records.length,
      proxied_records: proxied,
      record_types: byType,
    };
    if (values.json) {
      ctx.out(JSON.stringify(overview, null, 2));
      return EXIT.OK;
    }
    ctx.out(`Zone:        ${overview.name}`);
    ctx.out(`Status:      ${overview.status}${overview.paused ? ' (PAUSED: Cloudflare is not protecting this site)' : ''}`);
    ctx.out(`Plan:        ${overview.plan || 'unknown'}`);
    ctx.out(`Nameservers: ${overview.name_servers.join(', ') || 'n/a'}`);
    ctx.out(`DNS records: ${overview.dns_records} (${proxied} proxied) ${Object.entries(byType).map(([t, n]) => `${t}:${n}`).join(' ')}`);
    if (overview.status !== 'active') ctx.out('Note: zone is not active yet. Point your registrar at the nameservers above.');
    return EXIT.OK;
  }
  throw new UsageError(`Unknown subcommand "${sub}". Use list or show.`);
}

await mainIfDirect(import.meta.url, { meta, run });
