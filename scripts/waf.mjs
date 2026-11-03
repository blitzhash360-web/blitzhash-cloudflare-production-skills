// WAF custom rules (phase http_request_firewall_custom). Writes are dry runs unless --apply.
import { parse, EXIT, mainIfDirect, applyPlans } from './lib/cli.mjs';
import { resolveZone, UsageError } from './lib/api.mjs';
import { getEntrypoint, planAddRule, planDeleteRule, printRules } from './lib/rulesets.mjs';

const PHASE = 'http_request_firewall_custom';
const ACTIONS = ['block', 'managed_challenge', 'js_challenge', 'challenge'];

export const TEMPLATES = {
  'block-sensitive-files': {
    about: 'Block probes for secrets and source files: /.env, /.git/, backups, SQL dumps, wp-config',
    action: 'block',
    build: () =>
      '(http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git/") or ' +
      '(http.request.uri.path contains "/wp-config") or (ends_with(http.request.uri.path, ".sql")) or ' +
      '(ends_with(http.request.uri.path, ".bak")) or (http.request.uri.path contains "/.DS_Store")',
  },
  'block-wordpress-probes': {
    about: 'For sites that are NOT WordPress: block bots hitting /wp-login.php, /xmlrpc.php, /wp-admin',
    action: 'block',
    build: () =>
      '(http.request.uri.path contains "/wp-login.php") or (http.request.uri.path contains "/xmlrpc.php") or ' +
      '(starts_with(http.request.uri.path, "/wp-admin"))',
  },
  'challenge-admin': {
    about: 'Managed Challenge on your admin area (default /admin, change with --path)',
    action: 'managed_challenge',
    build: (v) => `(starts_with(http.request.uri.path, "${pathArg(v.path || '/admin')}"))`,
  },
  'challenge-countries': {
    about: 'Managed Challenge for traffic from countries you do not serve (--countries XX,YY)',
    action: 'managed_challenge',
    build: (v) => {
      if (!v.countries) throw new UsageError('challenge-countries needs --countries, e.g. --countries RU,KP');
      const cs = v.countries.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
      for (const c of cs) if (!/^[A-Z]{2}$/.test(c)) throw new UsageError(`"${c}" is not a 2-letter country code.`);
      return `(ip.src.country in {${cs.map((c) => `"${c}"`).join(' ')}})`;
    },
  },
  'challenge-empty-user-agent': {
    about: 'Managed Challenge for requests with no User-Agent (cheap scripts); check your webhooks first',
    action: 'managed_challenge',
    build: () => '(http.user_agent eq "")',
  },
};

function pathArg(p) {
  if (!/^\/[A-Za-z0-9._~\-\/]*$/.test(p)) throw new UsageError(`--path must look like /admin (letters, digits, - _ . / only).`);
  return p;
}

export const meta = {
  name: 'waf',
  summary: 'List, add (from safe templates or a custom expression) or delete WAF custom rules',
  usage: `Usage:
  cf-skills waf list      --zone <z> [--json]
  cf-skills waf templates
  cf-skills waf add       --zone <z> --template <name> [--path /admin] [--countries XX,YY] [--action <a>]
  cf-skills waf add       --zone <z> --expression '<rules language>' --action <a> --description "<text>"
  cf-skills waf delete    --zone <z> --rule-id <id>

Actions: ${ACTIONS.join(', ')}. New rules are appended at the end of the ruleset.
Adding a rule whose description already exists is skipped (safe to re-run).
Dry run by default; --apply then confirm (or --yes) to change anything.
Free plan: 5 custom rules, no regex ("matches"). Token: Zone Read + Zone WAF Read/Edit.`,
};

export async function run(argv, ctx) {
  const { values, positionals } = parse(
    argv,
    {
      template: { type: 'string' },
      expression: { type: 'string', short: 'e' },
      action: { type: 'string', short: 'a' },
      description: { type: 'string', short: 'd' },
      path: { type: 'string' },
      countries: { type: 'string' },
      'rule-id': { type: 'string' },
      disabled: { type: 'boolean' },
    },
    { writes: true }
  );
  const sub = positionals[0];
  if (values.help || !sub) {
    ctx.out(meta.usage);
    return values.help ? EXIT.OK : EXIT.USAGE;
  }
  if (sub === 'templates') {
    for (const [name, t] of Object.entries(TEMPLATES)) ctx.out(`${name.padEnd(28)} [${t.action}] ${t.about}`);
    return EXIT.OK;
  }
  const client = ctx.client();
  const zone = await resolveZone(client, values.zone || ctx.config.zone);
  const ep = await getEntrypoint(client, zone.id, PHASE);

  if (sub === 'list') {
    if (values.json) ctx.out(JSON.stringify((ep && ep.rules) || [], null, 2));
    else printRules(ctx, ep);
    return EXIT.OK;
  }
  let plan;
  if (sub === 'add') {
    let rule;
    if (values.template) {
      const t = TEMPLATES[values.template];
      if (!t) throw new UsageError(`Unknown template "${values.template}". Run: cf-skills waf templates`);
      if (values.expression) throw new UsageError('Use --template or --expression, not both.');
      rule = { description: values.description || `BlitzHash: ${values.template}`, expression: t.build(values), action: values.action || t.action };
    } else {
      if (!values.expression || !values.action || !values.description) throw new UsageError('Custom rules need --expression, --action and --description (or use --template).');
      rule = { description: values.description, expression: values.expression, action: values.action };
    }
    if (!ACTIONS.includes(rule.action)) throw new UsageError(`--action must be one of ${ACTIONS.join(', ')}.`);
    rule.enabled = !values.disabled;
    plan = planAddRule(ep, zone.id, PHASE, rule, 'WAF custom rule');
    if (plan.duplicate) {
      ctx.out(`A rule named "${rule.description}" already exists (${plan.duplicate.id}). Nothing to do.`);
      return EXIT.OK;
    }
    const count = ((ep && ep.rules) || []).length;
    if (count >= 5) ctx.out(`Note: this zone already has ${count} custom rules. The Free plan allows 5; Cloudflare will reject extra rules on Free.`);
  } else if (sub === 'delete') {
    plan = planDeleteRule(ep, zone.id, values['rule-id'], 'WAF custom rule');
  } else {
    throw new UsageError(`Unknown subcommand "${sub}". Use list, templates, add or delete.`);
  }
  await applyPlans(ctx, values, [plan], client);
  return EXIT.OK;
}

await mainIfDirect(import.meta.url, { meta, run });
