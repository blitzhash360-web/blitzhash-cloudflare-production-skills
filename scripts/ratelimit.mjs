// Rate limiting rules (phase http_ratelimit). Writes are dry runs unless --apply.
import { parse, EXIT, mainIfDirect, applyPlans } from './lib/cli.mjs';
import { resolveZone, UsageError } from './lib/api.mjs';
import { getEntrypoint, planAddRule, planDeleteRule, printRules } from './lib/rulesets.mjs';

const PHASE = 'http_ratelimit';
const ACTIONS = ['block', 'managed_challenge', 'js_challenge', 'challenge'];
// Supported values from Cloudflare docs; not every value is available on every plan (Free: 10s / 10s).
const PERIODS = [10, 15, 20, 30, 40, 45, 60, 90, 120, 180, 240, 300, 480, 600, 900, 1200, 1800, 2400, 3600, 65535, 86400];

export const TEMPLATES = {
  'protect-login': {
    about: 'Slow down password guessing on /login, /signin and /api/auth/* (5 requests / 10s per IP)',
    expression: '(http.request.uri.path eq "/login") or (http.request.uri.path eq "/signin") or (http.request.uri.path wildcard "/api/auth/*")',
    requests: 5,
  },
  'protect-api': {
    about: 'Cap each IP on /api/* so one script cannot run up your bill (50 requests / 10s per IP)',
    expression: '(http.request.uri.path wildcard "/api/*")',
    requests: 50,
  },
};

export const meta = {
  name: 'ratelimit',
  summary: 'List, add or delete rate limiting rules (dry run by default)',
  usage: `Usage:
  cf-skills ratelimit list      --zone <z> [--json]
  cf-skills ratelimit templates
  cf-skills ratelimit add       --zone <z> --template <protect-login|protect-api> [--requests n] [--period 10] [--timeout 10]
  cf-skills ratelimit add       --zone <z> --path /api/upload [--requests 20] [--period 10] [--timeout 10] [--action block] [--description "..."]
  cf-skills ratelimit add       --zone <z> --expression '<rules language>' --description "..." [...]
  cf-skills ratelimit delete    --zone <z> --rule-id <id>

Counts requests per IP per data center (cf.colo.id + ip.src), as Cloudflare requires.
Plan limits: Free = 1 rule, path-only expressions, 10s period and 10s timeout.
Dry run by default; --apply then confirm (or --yes). Token: Zone Read + Zone WAF Read/Edit.`,
};

function intIn(v, flag, def, allowed) {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || (allowed && !allowed.includes(n)) || n < 1) {
    throw new UsageError(`${flag} must be ${allowed ? 'one of ' + allowed.join(', ') : 'a positive integer'}.`);
  }
  return n;
}

export async function run(argv, ctx) {
  const { values, positionals } = parse(
    argv,
    {
      template: { type: 'string' },
      path: { type: 'string' },
      expression: { type: 'string', short: 'e' },
      requests: { type: 'string', short: 'r' },
      period: { type: 'string' },
      timeout: { type: 'string' },
      action: { type: 'string', short: 'a' },
      description: { type: 'string', short: 'd' },
      'rule-id': { type: 'string' },
    },
    { writes: true }
  );
  const sub = positionals[0];
  if (values.help || !sub) {
    ctx.out(meta.usage);
    return values.help ? EXIT.OK : EXIT.USAGE;
  }
  if (sub === 'templates') {
    for (const [name, t] of Object.entries(TEMPLATES)) ctx.out(`${name.padEnd(16)} ${t.about}`);
    return EXIT.OK;
  }
  const client = ctx.client();
  const zone = await resolveZone(client, values.zone || ctx.config.zone);
  const ep = await getEntrypoint(client, zone.id, PHASE);

  if (sub === 'list') {
    if (values.json) ctx.out(JSON.stringify((ep && ep.rules) || [], null, 2));
    else printRules(ctx, ep, (r) => (r.ratelimit ? `  [${r.ratelimit.requests_per_period} req / ${r.ratelimit.period}s, timeout ${r.ratelimit.mitigation_timeout}s]` : ''));
    return EXIT.OK;
  }
  let plan;
  if (sub === 'add') {
    const sources = [values.template, values.path, values.expression].filter(Boolean).length;
    if (sources !== 1) throw new UsageError('Pass exactly one of --template, --path or --expression.');
    let expression;
    let description = values.description;
    let defRequests = 20;
    if (values.template) {
      const t = TEMPLATES[values.template];
      if (!t) throw new UsageError(`Unknown template "${values.template}". Run: cf-skills ratelimit templates`);
      expression = t.expression;
      defRequests = t.requests;
      description = description || `BlitzHash: ${values.template}`;
    } else if (values.path) {
      if (!/^\/[A-Za-z0-9._~\-\/]*\*?$/.test(values.path)) throw new UsageError('--path must look like /api/upload or /api/*');
      expression = values.path.endsWith('*') ? `(http.request.uri.path wildcard "${values.path}")` : `(http.request.uri.path eq "${values.path}")`;
      description = description || `BlitzHash: rate limit ${values.path}`;
    } else {
      expression = values.expression;
      if (!description) throw new UsageError('--description is required with --expression.');
    }
    const action = values.action || 'block';
    if (!ACTIONS.includes(action)) throw new UsageError(`--action must be one of ${ACTIONS.join(', ')}.`);
    const rule = {
      description,
      expression,
      action,
      enabled: true,
      ratelimit: {
        characteristics: ['cf.colo.id', 'ip.src'],
        period: intIn(values.period, '--period', 10, PERIODS),
        requests_per_period: intIn(values.requests, '--requests', defRequests),
        mitigation_timeout: intIn(values.timeout, '--timeout', 10, PERIODS),
      },
    };
    plan = planAddRule(ep, zone.id, PHASE, rule, 'rate limiting rule');
    if (plan.duplicate) {
      ctx.out(`A rule named "${rule.description}" already exists (${plan.duplicate.id}). Nothing to do.`);
      return EXIT.OK;
    }
    if (/free/i.test(zone.plan || '') && (rule.ratelimit.period !== 10 || rule.ratelimit.mitigation_timeout !== 10)) {
      ctx.out('Note: this zone is on the Free plan, which only allows a 10s period and 10s timeout. Cloudflare will reject other values.');
    }
  } else if (sub === 'delete') {
    plan = planDeleteRule(ep, zone.id, values['rule-id'], 'rate limiting rule');
  } else {
    throw new UsageError(`Unknown subcommand "${sub}". Use list, templates, add or delete.`);
  }
  await applyPlans(ctx, values, [plan], client);
  return EXIT.OK;
}

await mainIfDirect(import.meta.url, { meta, run });
