// Turnstile widgets (account level) + ready-to-paste client/server snippets.
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { parse, EXIT, mainIfDirect, applyPlans, needAccount } from './lib/cli.mjs';
import { UsageError } from './lib/api.mjs';

const SNIPPETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'snippets', 'turnstile');
const FRAMEWORKS = { html: 'widget.html', next: 'nextjs-route.ts', express: 'express.mjs', worker: 'worker.mjs', siteverify: 'siteverify.mjs' };
const MODES = ['managed', 'non-interactive', 'invisible'];

export const meta = {
  name: 'turnstile',
  summary: 'List/create Turnstile widgets and print client + server-side siteverify snippets',
  usage: `Usage:
  cf-skills turnstile list    --account <id> [--json]
  cf-skills turnstile create  --account <id> --name "Contact form" --domains example.com,www.example.com [--mode managed] [--secret-out .env.local]
  cf-skills turnstile snippet --framework <html|next|express|worker|siteverify> [--sitekey <public sitekey>]

create is a dry run unless --apply (+ confirm or --yes). The new widget's SECRET is
never printed in full: pass --secret-out <git-ignored file> to append
TURNSTILE_SECRET_KEY=... to it, or rotate the secret in the dashboard later.
Account ID defaults to $CLOUDFLARE_ACCOUNT_ID. Token: Account > Turnstile > Read/Edit.`,
};

export function mask(s) {
  if (!s) return '';
  return s.length <= 8 ? '****' : `${s.slice(0, 4)}…${s.slice(-2)} (${s.length} chars, hidden)`;
}

export async function run(argv, ctx) {
  const { values, positionals } = parse(
    argv,
    {
      account: { type: 'string' },
      name: { type: 'string' },
      domains: { type: 'string' },
      mode: { type: 'string' },
      'secret-out': { type: 'string' },
      framework: { type: 'string', short: 'f' },
      sitekey: { type: 'string' },
    },
    { writes: true }
  );
  const sub = positionals[0];
  if (values.help || !sub) {
    ctx.out(meta.usage);
    return values.help ? EXIT.OK : EXIT.USAGE;
  }
  if (sub === 'snippet') {
    const file = FRAMEWORKS[values.framework || 'html'];
    if (!file) throw new UsageError(`--framework must be one of ${Object.keys(FRAMEWORKS).join(', ')}.`);
    let text = readFileSync(join(SNIPPETS, file), 'utf8');
    if (values.sitekey) {
      if (!/^[0-9A-Za-z_\-x]{10,}$/.test(values.sitekey)) throw new UsageError('--sitekey looks wrong. It is the PUBLIC site key (starts with 0x...). Never pass the secret here.');
      text = text.replaceAll('__SITEKEY__', values.sitekey);
    }
    ctx.out(text.trimEnd());
    if (file !== 'widget.html' && file !== 'siteverify.mjs') ctx.out(`\n// Also copy snippets/turnstile/siteverify.mjs into your project.`);
    return EXIT.OK;
  }
  const account = needAccount(ctx, values);
  const client = ctx.client();
  const base = `/accounts/${account}/challenges/widgets`;
  if (sub === 'list') {
    const widgets = await client.paginate(base);
    if (values.json) ctx.out(JSON.stringify(widgets.map(({ sitekey, name, domains, mode }) => ({ sitekey, name, domains, mode })), null, 2));
    else {
      if (!widgets.length) ctx.out('No Turnstile widgets yet.');
      for (const w of widgets) ctx.out(`${w.name.padEnd(28)} ${String(w.mode).padEnd(16)} ${w.sitekey}  ${(w.domains || []).join(', ')}`);
    }
    return EXIT.OK;
  }
  if (sub === 'create') {
    if (!values.name) throw new UsageError('--name is required.');
    if (!values.domains) throw new UsageError('--domains is required (comma-separated hostnames).');
    const domains = values.domains.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
    for (const d of domains) if (!/^[a-z0-9.-]+$/.test(d) || d.includes('://')) throw new UsageError(`"${d}" is not a bare hostname (no https://, no paths).`);
    const mode = values.mode || 'managed';
    if (!MODES.includes(mode)) throw new UsageError(`--mode must be one of ${MODES.join(', ')}.`);
    const secretOut = values['secret-out'] ? resolve(ctx.cwd, values['secret-out']) : null;
    if (secretOut) {
      const gi = join(ctx.cwd, '.gitignore');
      const ignored = existsSync(gi) && readFileSync(gi, 'utf8').split('\n').some((l) => l.trim() && secretOut.endsWith(l.trim().replace(/^\//, '').replace(/\*/g, '')));
      if (!ignored) ctx.out(`WARNING: make sure ${values['secret-out']} is listed in .gitignore before committing anything.`);
    }
    const plan = { method: 'POST', path: base, body: { name: values.name, domains, mode }, summary: `create Turnstile widget "${values.name}" (${mode}) for ${domains.join(', ')}` };
    const { applied, results } = await applyPlans(ctx, values, [plan], client);
    if (applied) {
      const w = results[0] || {};
      ctx.out(`Site key (public, goes in your HTML): ${w.sitekey}`);
      ctx.out(`Secret key (server only): ${mask(w.secret)}`);
      if (secretOut && w.secret) {
        appendFileSync(secretOut, `TURNSTILE_SECRET_KEY=${w.secret}\n`, { mode: 0o600 });
        ctx.out(`Secret written to ${values['secret-out']} as TURNSTILE_SECRET_KEY. Add the same value to your hosting provider's env vars.`);
      } else {
        ctx.out('Secret not saved. Copy it from the Cloudflare dashboard (Turnstile > widget > Settings) into your server env as TURNSTILE_SECRET_KEY.');
      }
      ctx.out(`Next: cf-skills turnstile snippet --framework html --sitekey ${w.sitekey}`);
    }
    return EXIT.OK;
  }
  throw new UsageError(`Unknown subcommand "${sub}". Use list, create or snippet.`);
}

await mainIfDirect(import.meta.url, { meta, run });
