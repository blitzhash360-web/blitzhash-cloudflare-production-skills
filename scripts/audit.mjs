// Read-only zone posture audit with plain-English findings and a score out of 100.
import { parse, EXIT, mainIfDirect } from './lib/cli.mjs';
import { resolveZone, CloudflareError, UsageError } from './lib/api.mjs';
import { resolverFor } from './lib/resolver.mjs';

export const meta = {
  name: 'audit',
  summary: 'Read-only security posture audit of a zone, with a score out of 100',
  usage: `Usage: cf-skills audit --zone <domain|zone-id> [--json] [--fail-under <score>] [--no-dns]

Read-only. Makes only GET requests; never changes anything.

Checks: SSL/TLS mode, Always Use HTTPS, minimum TLS version, WAF custom rules,
rate limiting rules, Bot Fight Mode, DNSSEC, DNS-only records exposing your
origin IP, and dangling CNAMEs (targets that no longer exist).

Options:
  -z, --zone <zone>      Domain name or zone ID (default: $CLOUDFLARE_ZONE_ID)
      --json             Machine-readable output
      --fail-under <n>   Exit with code 3 if the score is below n (for CI)
      --no-dns           Skip live DNS lookups for the dangling-CNAME check
  -h, --help             Show this help

Token permissions (read-only): Zone Read, Zone Settings Read, DNS Read,
Zone WAF Read, Bot Management Read. See docs/TOKEN-PERMISSIONS.md.`,
};

const MAIL_NAME = /^(mail|smtp|imap|pop3?|mx\d*|webmail|autodiscover|autoconfig|email)\./i;
const POINTS = { ssl: 15, https: 10, tls: 10, waf: 15, ratelimit: 15, bots: 10, dnssec: 10, origin: 10, dangling: 5 };
const FACTOR = { pass: 1, warn: 0.5, fail: 0 };

async function safe(fn) {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    if (e instanceof CloudflareError) return { ok: false, status: e.status, message: e.message };
    throw e;
  }
}

function unknown(id, title, r, permission) {
  return {
    id,
    title,
    status: 'unknown',
    finding: `Could not read this (HTTP ${r.status ?? '?'}). The token probably lacks "${permission}".`,
    fix: `Add the "${permission}" permission to your read-only token, or skip this check.`,
  };
}

async function entrypointRules(client, zoneId, phase) {
  const { status, data } = await client.request('GET', `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`, {
    allowStatus: [404],
  });
  if (status === 404) return [];
  return ((data && data.result && data.result.rules) || []).filter((r) => r.enabled !== false);
}

export async function collect(ctx, zoneArg, { dns = true } = {}) {
  const client = ctx.client();
  const zone = await resolveZone(client, zoneArg);
  const z = zone.id;
  const setting = (name) => safe(() => client.get(`/zones/${z}/settings/${name}`));
  const [ssl, https, tls, bots, dnssec, waf, rl, records] = await Promise.all([
    setting('ssl'),
    setting('always_use_https'),
    setting('min_tls_version'),
    safe(() => client.get(`/zones/${z}/bot_management`)),
    safe(() => client.get(`/zones/${z}/dnssec`)),
    safe(() => entrypointRules(client, z, 'http_request_firewall_custom')),
    safe(() => entrypointRules(client, z, 'http_ratelimit')),
    safe(() => client.paginate(`/zones/${z}/dns_records`)),
  ]);
  let resolved = null;
  if (dns && records.ok) {
    const resolver = resolverFor(ctx);
    resolved = {};
    const cnames = records.value.filter((r) => r.type === 'CNAME').slice(0, 50);
    await Promise.all(
      cnames.map(async (r) => {
        resolved[r.content.toLowerCase()] = await resolver.exists(r.content);
      })
    );
  }
  return { zone, ssl, https, tls, bots, dnssec, waf, rl, records, resolved };
}

export function evaluate(data) {
  const checks = [];
  const { ssl, https, tls, bots, dnssec, waf, rl, records, resolved } = data;

  // 1. SSL/TLS encryption mode
  if (!ssl.ok) checks.push(unknown('ssl', 'SSL/TLS mode', ssl, 'Zone Settings Read'));
  else {
    const v = ssl.value.value;
    if (v === 'strict' || v === 'origin_pull')
      checks.push({ id: 'ssl', title: 'SSL/TLS mode', status: 'pass', finding: 'Full (strict): traffic is encrypted end to end and your origin certificate is validated.' });
    else if (v === 'full')
      checks.push({ id: 'ssl', title: 'SSL/TLS mode', status: 'warn', finding: 'Full: encrypted to your server, but the origin certificate is not validated.', fix: 'Install a valid or Cloudflare Origin CA certificate, then switch to Full (strict).' });
    else
      checks.push({ id: 'ssl', title: 'SSL/TLS mode', status: 'fail', finding: v === 'flexible' ? 'Flexible: traffic between Cloudflare and your server is NOT encrypted.' : `"${v}": HTTPS is not protecting visitors.`, fix: 'Put a certificate on your origin (Cloudflare Origin CA is free), then set SSL/TLS to Full (strict).' });
  }

  // 2. Always Use HTTPS
  if (!https.ok) checks.push(unknown('https', 'Always Use HTTPS', https, 'Zone Settings Read'));
  else if (https.value.value === 'on') checks.push({ id: 'https', title: 'Always Use HTTPS', status: 'pass', finding: 'On: plain http:// requests are redirected to https://.' });
  else checks.push({ id: 'https', title: 'Always Use HTTPS', status: 'fail', finding: 'Off: visitors can still load your site over plain http://.', fix: 'SSL/TLS > Edge Certificates > turn on Always Use HTTPS.' });

  // 3. Minimum TLS version
  if (!tls.ok) checks.push(unknown('tls', 'Minimum TLS version', tls, 'Zone Settings Read'));
  else {
    const v = parseFloat(tls.value.value);
    if (v >= 1.2) checks.push({ id: 'tls', title: 'Minimum TLS version', status: 'pass', finding: `TLS ${tls.value.value}: old, broken protocol versions are refused.` });
    else checks.push({ id: 'tls', title: 'Minimum TLS version', status: 'warn', finding: `TLS ${tls.value.value}: outdated TLS 1.0/1.1 clients are still accepted.`, fix: 'Set Minimum TLS Version to 1.2 (check you have no very old clients first).' });
  }

  // 4. WAF custom rules
  if (!waf.ok) checks.push(unknown('waf', 'WAF custom rules', waf, 'Zone WAF Read'));
  else if (waf.value.length) checks.push({ id: 'waf', title: 'WAF custom rules', status: 'pass', finding: `${waf.value.length} enabled custom rule(s).` });
  else checks.push({ id: 'waf', title: 'WAF custom rules', status: 'fail', finding: 'No custom firewall rules: bots can freely probe /.env, /.git, /wp-login.php and your admin pages.', fix: 'Start with the block-sensitive-files and challenge-admin templates: cf-skills waf add --template <name>.' });

  // 5. Rate limiting
  if (!rl.ok) checks.push(unknown('ratelimit', 'Rate limiting', rl, 'Zone WAF Read'));
  else if (rl.value.length) checks.push({ id: 'ratelimit', title: 'Rate limiting', status: 'pass', finding: `${rl.value.length} enabled rate limiting rule(s).` });
  else checks.push({ id: 'ratelimit', title: 'Rate limiting', status: 'fail', finding: 'No rate limits: one script can hammer your login or API (and your bill) with no brake.', fix: 'Add a rule for login/API paths: cf-skills ratelimit add --template protect-login.' });

  // 6. Bot Fight Mode
  if (!bots.ok) checks.push(unknown('bots', 'Bot protection', bots, 'Bot Management Read'));
  else {
    const b = bots.value || {};
    const sbfm = ['block', 'managed_challenge'].includes(b.sbfm_definitely_automated);
    if (b.fight_mode || sbfm) checks.push({ id: 'bots', title: 'Bot protection', status: 'pass', finding: 'Bot Fight Mode is on: known bad bots are challenged.' });
    else checks.push({ id: 'bots', title: 'Bot protection', status: 'warn', finding: 'Bot Fight Mode is off.', fix: 'Security > Bots > turn on Bot Fight Mode (test that your own API clients and webhooks still work).' });
  }

  // 7. DNSSEC
  if (!dnssec.ok) checks.push(unknown('dnssec', 'DNSSEC', dnssec, 'DNS Read'));
  else {
    const s = dnssec.value && dnssec.value.status;
    if (s === 'active') checks.push({ id: 'dnssec', title: 'DNSSEC', status: 'pass', finding: 'Active: DNS answers for your domain are signed.' });
    else if (s === 'pending') checks.push({ id: 'dnssec', title: 'DNSSEC', status: 'warn', finding: 'Pending: the DS record has not been added at your registrar yet.', fix: 'Copy the DS record from DNS > Settings into your registrar.' });
    else checks.push({ id: 'dnssec', title: 'DNSSEC', status: 'fail', finding: 'Off: DNS answers for your domain can be spoofed.', fix: 'DNS > Settings > Enable DNSSEC, then add the DS record at your registrar.' });
  }

  // 8 + 9. DNS records: origin exposure and dangling CNAMEs
  if (!records.ok) {
    checks.push(unknown('origin', 'Origin IP exposure', records, 'DNS Read'));
    checks.push(unknown('dangling', 'Dangling CNAMEs', records, 'DNS Read'));
  } else {
    const recs = records.value;
    const ipRecs = recs.filter((r) => r.type === 'A' || r.type === 'AAAA');
    const proxiedIps = new Set(ipRecs.filter((r) => r.proxied).map((r) => r.content));
    const exposed = ipRecs.filter((r) => !r.proxied);
    const web = exposed.filter((r) => !MAIL_NAME.test(r.name) || proxiedIps.has(r.content));
    const mailOnly = exposed.filter((r) => !web.includes(r));
    if (web.length) {
      const names = web.map((r) => `${r.name} -> ${r.content}${proxiedIps.has(r.content) ? ' (same IP as your site)' : ''}`);
      checks.push({ id: 'origin', title: 'Origin IP exposure', status: 'fail', finding: `${web.length} DNS-only record(s) reveal your server's real IP, so attackers can go around Cloudflare:`, fix: 'Turn on the orange-cloud proxy for web records (cf-skills dns update --name <n> --type A --proxied true), move mail to a different IP, then lock the origin to Cloudflare IPs.', items: names });
    } else if (mailOnly.length) {
      checks.push({ id: 'origin', title: 'Origin IP exposure', status: 'warn', finding: `Only mail records are DNS-only (${mailOnly.map((r) => r.name).join(', ')}). Fine if mail runs on a different server than your site.`, fix: 'Confirm the mail server IP is not your web server.' });
    } else {
      checks.push({ id: 'origin', title: 'Origin IP exposure', status: 'pass', finding: `All ${ipRecs.length} A/AAAA record(s) are proxied through Cloudflare.` });
    }

    const cnames = recs.filter((r) => r.type === 'CNAME');
    if (!resolved) {
      checks.push({ id: 'dangling', title: 'Dangling CNAMEs', status: 'unknown', finding: 'Skipped (--no-dns).' });
    } else {
      const dead = cnames.filter((r) => resolved[r.content.toLowerCase()] === false);
      if (dead.length) {
        const names = dead.map((r) => `${r.name} -> ${r.content}`);
        checks.push({ id: 'dangling', title: 'Dangling CNAMEs', status: 'fail', finding: `${dead.length} CNAME(s) point at hosts that no longer exist. Someone could claim them and serve content on your domain:`, fix: 'Delete records you no longer use (cf-skills dns delete --name <n> --type CNAME), or re-create the target.', items: names });
      } else {
        checks.push({ id: 'dangling', title: 'Dangling CNAMEs', status: 'pass', finding: `${cnames.length} CNAME target(s) checked; none are dangling.` });
      }
    }
  }

  let earned = 0;
  let possible = 0;
  for (const c of checks) {
    c.points = POINTS[c.id];
    if (c.status === 'unknown') continue;
    possible += c.points;
    earned += c.points * FACTOR[c.status];
  }
  const score = possible ? Math.round((earned / possible) * 100) : 0;
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  const counts = { pass: 0, warn: 0, fail: 0, unknown: 0 };
  for (const c of checks) counts[c.status]++;
  return { checks, score, grade, counts };
}

const LABEL = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', unknown: 'SKIP' };

function wrap(text, width, indent) {
  const words = String(text).split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.map((l) => indent + l);
}

export function formatReport(zone, result) {
  const lines = [];
  lines.push('BlitzHash Production Skills for Cloudflare: zone audit');
  lines.push(`Zone: ${zone.name}${zone.plan ? ` (${zone.plan})` : ''}. Read-only, nothing was changed.`);
  lines.push('');
  for (const c of result.checks) {
    lines.push(`[${LABEL[c.status]}] ${c.title}`);
    lines.push(...wrap(c.finding, 60, '       '));
    for (const it of c.items || []) lines.push(`         - ${it}`);
    if (c.fix && c.status !== 'pass') lines.push(...wrap('Fix: ' + c.fix, 60, '       '));
  }
  lines.push('');
  const { counts } = result;
  lines.push(`Score: ${result.score}/100 (${result.grade}). ${counts.fail} fail, ${counts.warn} warn, ${counts.pass} pass${counts.unknown ? `, ${counts.unknown} skipped` : ''}.`);
  if (counts.fail || counts.warn) lines.push('Fix the FAIL items first. Every write command is a dry run until you add --apply.');
  return lines.join('\n');
}

export async function run(argv, ctx) {
  const { values } = parse(argv, { 'fail-under': { type: 'string' }, 'no-dns': { type: 'boolean' } });
  if (values.help) {
    ctx.out(meta.usage);
    return EXIT.OK;
  }
  let failUnder = null;
  if (values['fail-under'] !== undefined) {
    failUnder = Number(values['fail-under']);
    if (!Number.isFinite(failUnder) || failUnder < 0 || failUnder > 100) throw new UsageError('--fail-under must be a number from 0 to 100.');
  }
  const data = await collect(ctx, values.zone || ctx.config.zone, { dns: !values['no-dns'] });
  const result = evaluate(data);
  if (values.json) ctx.out(JSON.stringify({ zone: { id: data.zone.id, name: data.zone.name, plan: data.zone.plan }, ...result }, null, 2));
  else ctx.out(formatReport(data.zone, result));
  if (failUnder !== null && result.score < failUnder) return EXIT.BELOW_THRESHOLD;
  return EXIT.OK;
}

await mainIfDirect(import.meta.url, { meta, run });
