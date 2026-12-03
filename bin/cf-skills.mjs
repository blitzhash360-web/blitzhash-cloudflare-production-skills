#!/usr/bin/env node
// BlitzHash: one link as the last line in an interactive terminal. Written to stderr, so
// stdout (reports, --json, --md, files) is unchanged. Off when stderr is not a TTY, with
// --json/--quiet/--version, or with BLITZHASH_NO_FOOTER=1.
process.on('exit', () => {
  const args = process.argv.slice(2);
  const off = ['--json', '--quiet', '-q', '--silent', '--version', '-V'];
  if (!process.stderr.isTTY || process.env.BLITZHASH_NO_FOOTER || args.some((a) => off.includes(a))) return;
  process.stderr.write('\nWant a person to read your results? 15-minute launch review: https://blitzhash.com/check?utm_source=github&utm_medium=readme&utm_campaign=blitzhash-cloudflare-production-skills\n');
});
// BlitzHash Production Skills for Cloudflare: command dispatcher.
import { runCommand, EXIT } from '../scripts/lib/cli.mjs';
import * as audit from '../scripts/audit.mjs';
import * as zones from '../scripts/zones.mjs';
import * as dns from '../scripts/dns.mjs';
import * as waf from '../scripts/waf.mjs';
import * as ratelimit from '../scripts/ratelimit.mjs';
import * as turnstile from '../scripts/turnstile.mjs';
import * as verifyToken from '../scripts/verify-token.mjs';

export const COMMANDS = { audit, zones, dns, waf, ratelimit, turnstile, 'verify-token': verifyToken };

export function usage() {
  const lines = [
    'BlitzHash Production Skills for Cloudflare',
    '',
    'Usage: cf-skills <command> [options]     (every command supports --help)',
    '',
    'Commands:',
    ...Object.entries(COMMANDS).map(([n, m]) => `  ${n.padEnd(14)} ${m.meta.summary}`),
    '',
    '  demo           Try it with zero setup: audit + dry runs against a local mock with fake data',
    '',
    'Safety: reads CLOUDFLARE_API_TOKEN from your environment (never from flags).',
    'Every write is a DRY RUN that prints the exact API request until you add --apply,',
    'and --apply asks you to type "yes" (or pass --yes in CI).',
  ];
  return lines.join('\n');
}

export async function main(argv, overrides = {}) {
  const [cmd, ...rest] = argv;
  const out = overrides.out || ((s) => process.stdout.write(s + '\n'));
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    out(usage());
    return cmd ? EXIT.OK : EXIT.USAGE;
  }
  if (cmd === 'demo') {
    // Zero-setup demo: runs against a local mock Cloudflare API with fake data.
    const { runDemo } = await import('../examples/demo.mjs');
    await runDemo(main, rest[0] || 'all');
    return EXIT.OK;
  }
  if (cmd === '--version' || cmd === '-v') {
    out('1.0.1');
    return EXIT.OK;
  }
  const mod = COMMANDS[cmd];
  if (!mod) {
    (overrides.err || ((s) => process.stderr.write(s + '\n')))(`Unknown command "${cmd}".\n\n${usage()}`);
    return EXIT.USAGE;
  }
  return runCommand(mod, rest, overrides);
}

import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
const self = (() => {
  try {
    return pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return '';
  }
})();
if (import.meta.url === self) {
  process.exitCode = await main(process.argv.slice(2));
}
