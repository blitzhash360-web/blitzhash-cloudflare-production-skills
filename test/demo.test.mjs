import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/cf-skills.mjs', import.meta.url));

test('cf-skills demo runs the audit against the local mock with no token', () => {
  const env = { ...process.env };
  delete env.CLOUDFLARE_API_TOKEN;
  const out = execFileSync(process.execPath, [bin, 'demo', 'audit'], { env, encoding: 'utf8' });
  assert.match(out, /Score: \d+\/100/);
  assert.doesNotMatch(out, /api\.cloudflare\.com\/client\/v4\/zones\/[a-f0-9]{32}\/rulesets"? -H/);
});
