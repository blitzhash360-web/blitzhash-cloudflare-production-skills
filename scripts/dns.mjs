// DNS records and subdomains. Writes are dry runs unless --apply (+ confirm or --yes).
import { isIP } from 'node:net';
import { parse, EXIT, mainIfDirect, applyPlans } from './lib/cli.mjs';
import { resolveZone, UsageError } from './lib/api.mjs';

export const meta = {
  name: 'dns',
  summary: 'List, add, update or delete DNS records and subdomains (dry run by default)',
  usage: `Usage:
  cf-skills dns list      --zone <z> [--type A] [--json]
  cf-skills dns add       --zone <z> --type <A|AAAA|CNAME|TXT|MX|CAA> --name <n> --content <v> [--proxied true|false] [--ttl 1] [--priority 10] [--comment "..."]
  cf-skills dns subdomain --zone <z> --name app --target <host-or-ip> [--proxied true|false]
  cf-skills dns update    --zone <z> (--id <record-id> | --name <n> --type <t>) [--content v] [--proxied true|false] [--ttl n] [--comment "..."]
  cf-skills dns delete    --zone <z> (--id <record-id> | --name <n> --type <t>)

Names may be short ("app") or full ("app.example.com"); "@" means the root domain.
Writes print the exact API request and change NOTHING until you add --apply,
then ask you to type "yes" (or pass --yes in CI).
Token permissions: Zone Read + DNS Read (list) / DNS Edit (writes).`,
};

const TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'CAA', 'NS', 'SRV'];
const PROXYABLE = ['A', 'AAAA', 'CNAME'];

function fqdn(name, zoneName) {
  if (!name) throw new UsageError('--name is required.');
  const n = name.toLowerCase().replace(/\.$/, '');
  if (n === '@' || n === zoneName) return zoneName;
  if (n.endsWith('.' + zoneName)) return n;
  if (!/^[a-z0-9*_]([a-z0-9_-]*[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?)*$/.test(n)) throw new UsageError(`"${name}" is not a valid DNS name.`);
  return `${n}.${zoneName}`;
}

function bool(v, flag) {
  if (v === undefined) return undefined;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new UsageError(`${flag} must be true or false.`);
}

function intOpt(v, flag, min, max) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`${flag} must be an integer from ${min} to ${max}.`);
  return n;
}

function validateContent(type, content) {
  if (content === undefined || content === '') throw new UsageError('--content is required.');
  if (type === 'A' && isIP(content) !== 4) throw new UsageError(`A records need an IPv4 address, got "${content}".`);
  if (type === 'AAAA' && isIP(content) !== 6) throw new UsageError(`AAAA records need an IPv6 address, got "${content}".`);
  if (type === 'CNAME' && isIP(content)) throw new UsageError('A CNAME must point at a hostname, not an IP. Use an A/AAAA record.');
}

async function findRecord(client, zone, values) {
  if (values.id) {
    const r = await client.get(`/zones/${zone.id}/dns_records/${values.id}`);
    return r;
  }
  if (!values.type) throw new UsageError('Pass --id, or --name together with --type.');
  const name = fqdn(values.name, zone.name);
  const list = await client.paginate(`/zones/${zone.id}/dns_records`, { name, type: values.type.toUpperCase() });
  if (!list.length) throw new UsageError(`No ${values.type.toUpperCase()} record named ${name}.`);
  if (list.length > 1) throw new UsageError(`${list.length} ${values.type.toUpperCase()} records named ${name}; pass --id to pick one:\n` + list.map((r) => `  ${r.id}  ${r.content}`).join('\n'));
  return list[0];
}

function buildRecord(values, zone, type, name, content) {
  type = type.toUpperCase();
  if (!TYPES.includes(type)) throw new UsageError(`--type must be one of ${TYPES.join(', ')}.`);
  validateContent(type, content);
  const body = { type, name: fqdn(name, zone.name), content, ttl: intOpt(values.ttl, '--ttl', 1, 86400) ?? 1 };
  const proxied = bool(values.proxied, '--proxied');
  if (PROXYABLE.includes(type)) body.proxied = proxied ?? true;
  else if (proxied) throw new UsageError(`${type} records cannot be proxied.`);
  if (type === 'MX') body.priority = intOpt(values.priority, '--priority', 0, 65535) ?? 10;
  if (values.comment) body.comment = values.comment;
  return body;
}

export async function run(argv, ctx) {
  const { values, positionals } = parse(
    argv,
    {
      type: { type: 'string', short: 't' },
      name: { type: 'string', short: 'n' },
      content: { type: 'string', short: 'c' },
      target: { type: 'string' },
      proxied: { type: 'string' },
      ttl: { type: 'string' },
      priority: { type: 'string' },
      comment: { type: 'string' },
      id: { type: 'string' },
    },
    { writes: true }
  );
  const sub = positionals[0];
  if (values.help || !sub) {
    ctx.out(meta.usage);
    return values.help ? EXIT.OK : EXIT.USAGE;
  }
  const client = ctx.client();
  const zone = await resolveZone(client, values.zone || ctx.config.zone);
  const base = `/zones/${zone.id}/dns_records`;

  if (sub === 'list') {
    const recs = await client.paginate(base, { type: values.type && values.type.toUpperCase() });
    if (values.json) ctx.out(JSON.stringify(recs.map(({ id, type, name, content, proxied, ttl }) => ({ id, type, name, content, proxied, ttl })), null, 2));
    else {
      if (!recs.length) ctx.out('No records.');
      for (const r of recs) ctx.out(`${r.type.padEnd(6)} ${r.name.padEnd(36)} ${String(r.content).padEnd(40)} ${r.proxied ? 'proxied' : 'dns-only'}  ${r.id}`);
    }
    return EXIT.OK;
  }

  let plans = [];
  if (sub === 'add' || sub === 'subdomain') {
    let type = values.type;
    let content = values.content;
    if (sub === 'subdomain') {
      if (!values.target) throw new UsageError('--target is required (a hostname such as cname.vercel-dns.com, or an IP).');
      content = values.target;
      const ip = isIP(content);
      type = ip === 4 ? 'A' : ip === 6 ? 'AAAA' : 'CNAME';
    }
    if (!type) throw new UsageError('--type is required.');
    const body = buildRecord(values, zone, type, values.name, content);
    const existing = await client.paginate(base, { name: body.name });
    const clash = existing.filter((r) => r.type === body.type && r.content === body.content);
    if (clash.length) {
      ctx.out(`Already exists: ${body.type} ${body.name} -> ${body.content} (${clash[0].id}). Nothing to do.`);
      return EXIT.OK;
    }
    if (body.type === 'CNAME' && existing.length) throw new UsageError(`${body.name} already has ${existing.length} record(s); a CNAME cannot share a name with other records. Update or delete them first.`);
    const notes = [];
    if (body.proxied === false && (body.type === 'A' || body.type === 'AAAA')) notes.push('WARNING: DNS-only A/AAAA records reveal your server IP. Prefer --proxied true unless this is mail or a non-HTTP service.');
    if (body.type === 'CNAME' && body.proxied && /vercel|netlify|herokuapp|github\.io|lovable|replit|bolt/i.test(body.content)) notes.push('Note: many app hosts (Vercel, Netlify, etc.) ask for DNS-only (--proxied false) or need extra SSL settings when proxied. Follow your host\'s custom-domain guide.');
    plans.push({ method: 'POST', path: base, body, summary: `create ${body.type} ${body.name} -> ${body.content}${body.proxied === undefined ? '' : body.proxied ? ' (proxied)' : ' (DNS only)'}` });
    notes.forEach((n) => ctx.out(n));
  } else if (sub === 'update') {
    const rec = await findRecord(client, zone, values);
    const patch = {};
    const diff = [];
    if (values.content !== undefined && values.content !== rec.content) {
      validateContent(rec.type, values.content);
      patch.content = values.content;
      diff.push(`content: ${rec.content} -> ${values.content}`);
    }
    const proxied = bool(values.proxied, '--proxied');
    if (proxied !== undefined && proxied !== rec.proxied) {
      if (!PROXYABLE.includes(rec.type)) throw new UsageError(`${rec.type} records cannot be proxied.`);
      patch.proxied = proxied;
      diff.push(`proxied: ${rec.proxied} -> ${proxied}`);
    }
    const ttl = intOpt(values.ttl, '--ttl', 1, 86400);
    if (ttl !== undefined && ttl !== rec.ttl) {
      patch.ttl = ttl;
      diff.push(`ttl: ${rec.ttl} -> ${ttl}`);
    }
    if (values.comment !== undefined && values.comment !== (rec.comment || '')) {
      patch.comment = values.comment;
      diff.push(`comment: "${rec.comment || ''}" -> "${values.comment}"`);
    }
    if (!diff.length) {
      ctx.out(`No changes: ${rec.type} ${rec.name} already matches.`);
      return EXIT.OK;
    }
    plans.push({ method: 'PATCH', path: `${base}/${rec.id}`, body: patch, diff, summary: `update ${rec.type} ${rec.name}` });
  } else if (sub === 'delete') {
    const rec = await findRecord(client, zone, values);
    plans.push({ method: 'DELETE', path: `${base}/${rec.id}`, diff: [`- ${rec.type} ${rec.name} -> ${rec.content}${rec.proxied ? ' (proxied)' : ''}`], summary: `delete ${rec.type} ${rec.name} -> ${rec.content}` });
  } else {
    throw new UsageError(`Unknown subcommand "${sub}". Use list, add, subdomain, update or delete.`);
  }
  await applyPlans(ctx, values, plans, client);
  return EXIT.OK;
}

await mainIfDirect(import.meta.url, { meta, run });
