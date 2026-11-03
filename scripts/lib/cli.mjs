// Shared CLI plumbing: arg parsing, plan printing (dry run), confirmation, exit codes.
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, getConfig, ConfigError, UsageError, CloudflareError, PUBLIC_BASE, redact } from './api.mjs';

export const EXIT = { OK: 0, ERROR: 1, USAGE: 2, BELOW_THRESHOLD: 3 };

export const COMMON_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  zone: { type: 'string', short: 'z' },
  json: { type: 'boolean' },
};
export const WRITE_OPTIONS = {
  apply: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
};

export function parse(argv, options, { writes = false } = {}) {
  try {
    return parseArgs({
      args: argv,
      options: { ...COMMON_OPTIONS, ...(writes ? WRITE_OPTIONS : {}), ...options },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    throw new UsageError(e.message);
  }
}

/** Load KEY=VALUE lines from ./.env into a copy of the env (existing vars win). Values are never printed. */
export function loadDotEnv(env, cwd) {
  const file = join(cwd, '.env');
  if (!existsSync(file)) return env;
  const merged = { ...env };
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || merged[m[1]]) continue;
    merged[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return merged;
}

export function makeContext(overrides = {}) {
  const env = overrides.env || loadDotEnv(process.env, process.cwd());
  const stdout = overrides.stdout || process.stdout;
  const stderr = overrides.stderr || process.stderr;
  const ctx = {
    env,
    out: overrides.out || ((s = '') => stdout.write(s + '\n')),
    err: overrides.err || ((s = '') => stderr.write(s + '\n')),
    stdin: overrides.stdin || process.stdin,
    isTTY: overrides.isTTY !== undefined ? overrides.isTTY : Boolean(process.stdin.isTTY && process.stdout.isTTY),
    fetchImpl: overrides.fetchImpl || globalThis.fetch,
    resolver: overrides.resolver,
    cwd: overrides.cwd || process.cwd(),
  };
  ctx.config = getConfig(env);
  ctx.client = () => createClient({ token: ctx.config.token, base: ctx.config.base, fetchImpl: ctx.fetchImpl });
  return ctx;
}

function q(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

/** Print one planned API change exactly as it would be sent (token shown as an env var reference). */
export function printPlan(ctx, plan, i, n) {
  const url = PUBLIC_BASE + plan.path;
  ctx.out(`PLAN ${i}/${n}: ${plan.summary}`);
  ctx.out(`  ${plan.method} ${url}`);
  if (plan.diff && plan.diff.length) {
    ctx.out('  changes:');
    for (const d of plan.diff) ctx.out(`    ${d}`);
  }
  if (plan.body !== undefined) {
    ctx.out('  body:');
    for (const line of JSON.stringify(plan.body, null, 2).split('\n')) ctx.out('    ' + line);
  }
  let curl = `curl -X ${plan.method} "${url}" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"`;
  if (plan.body !== undefined) curl += ` -H "Content-Type: application/json" --data ${q(JSON.stringify(plan.body))}`;
  ctx.out(`  equivalent: ${curl}`);
}

export async function confirm(ctx, question) {
  const rl = createInterface({ input: ctx.stdin, output: process.stderr, terminal: false });
  ctx.err(question);
  const answer = await new Promise((resolve) => {
    rl.once('line', (l) => resolve(l));
    rl.once('close', () => resolve(''));
  });
  rl.close();
  return answer.trim().toLowerCase() === 'yes';
}

/**
 * Dry run by default. Only sends the requests when --apply is given AND the user confirms
 * (interactive "yes") or passes --yes.
 */
export async function applyPlans(ctx, values, plans, client) {
  if (!plans.length) {
    ctx.out('Nothing to change.');
    return { applied: false, results: [] };
  }
  plans.forEach((p, i) => printPlan(ctx, p, i + 1, plans.length));
  if (!values.apply) {
    ctx.out('');
    ctx.out('DRY RUN: nothing was changed. Re-run with --apply to make this change (you will be asked to confirm).');
    return { applied: false, results: [] };
  }
  if (!values.yes) {
    if (!ctx.isTTY) {
      throw new UsageError(
        'Refusing to apply: no interactive terminal to confirm. Review the plan above, then re-run with --apply --yes.'
      );
    }
    const ok = await confirm(ctx, `Apply ${plans.length} change(s) to Cloudflare? Type "yes" to continue:`);
    if (!ok) {
      ctx.out('Aborted. Nothing was changed.');
      return { applied: false, results: [] };
    }
  }
  const results = [];
  for (const p of plans) {
    const { data } = await client.request(p.method, p.path, { body: p.body });
    results.push(data && data.result);
    ctx.out(`APPLIED: ${p.summary}`);
  }
  return { applied: true, results };
}

/** Run a command module ({ meta, run }) with error handling. Returns an exit code. */
export async function runCommand(mod, argv, overrides = {}) {
  const ctx = makeContext(overrides);
  try {
    const code = await mod.run(argv, ctx);
    return code === undefined ? EXIT.OK : code;
  } catch (e) {
    const msg = redact(e && e.message ? e.message : String(e), ctx.config.token);
    if (e instanceof UsageError || e instanceof ConfigError) {
      ctx.err(`Error: ${msg}`);
      if (e instanceof UsageError) ctx.err(`Run with --help for usage.`);
      return EXIT.USAGE;
    }
    if (e instanceof CloudflareError) {
      ctx.err(`Cloudflare API error: ${msg}`);
      return EXIT.ERROR;
    }
    ctx.err(`Unexpected error: ${msg}`);
    return EXIT.ERROR;
  }
}

/** Allow `node scripts/<cmd>.mjs ...` to run a module directly. */
export function isMain(importMetaUrl) {
  return process.argv[1] && importMetaUrl === pathToFileURL(process.argv[1]).href;
}

export async function mainIfDirect(importMetaUrl, mod) {
  if (isMain(importMetaUrl)) {
    process.exitCode = await runCommand(mod, process.argv.slice(2));
  }
}

export function needAccount(ctx, values) {
  const id = values.account || ctx.config.accountId;
  if (!id) throw new UsageError('No account given. Pass --account <account id> or set CLOUDFLARE_ACCOUNT_ID.');
  return id;
}
