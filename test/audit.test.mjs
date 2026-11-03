import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli, mockFrom, RISKY, HARDENED } from './helpers.mjs';
import { evaluate } from '../scripts/audit.mjs';

test('audit: risky demo zone gets a low score with plain-English findings', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['audit', '--zone', 'demo-founder-app.example']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /\[FAIL\] SSL\/TLS mode/);
    const flat = r.stdout.replace(/\s+/g, ' ');
    assert.match(flat, /Flexible: traffic between Cloudflare and your server is NOT encrypted/);
    assert.match(r.stdout, /\[FAIL\] Always Use HTTPS/);
    assert.match(r.stdout, /\[WARN\] Minimum TLS version/);
    assert.match(r.stdout, /\[FAIL\] WAF custom rules/);
    assert.match(r.stdout, /\[FAIL\] Rate limiting/);
    assert.match(r.stdout, /\[WARN\] Bot protection/);
    assert.match(r.stdout, /\[FAIL\] DNSSEC/);
    assert.match(r.stdout, /\[FAIL\] Origin IP exposure/);
    assert.match(r.stdout, /staging\.demo-founder-app\.example -> 203\.0\.113\.10/);
    assert.match(r.stdout, /mail\.demo-founder-app\.example -> 203\.0\.113\.10 \(same IP as your site\)/);
    assert.match(r.stdout, /\[FAIL\] Dangling CNAMEs/);
    assert.match(r.stdout, /old-landing\.demo-founder-app\.example -> deleted-project\.herokuapp\.example/);
    assert.doesNotMatch(r.stdout, /app\.demo-founder-app\.example -> cname/); // resolving CNAME not flagged
    assert.match(r.stdout, /Score: 10\/100 \(F\)/);
    assert.equal(mock.writes().length, 0, 'audit must never write');
  } finally {
    await mock.close();
  }
});

test('audit: hardened zone scores 100, JSON output, zone by id', async () => {
  const mock = await mockFrom('hardened-zone.json');
  try {
    const r = await cli(mock, ['audit', '--zone', HARDENED, '--json']);
    assert.equal(r.code, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.score, 100);
    assert.equal(j.grade, 'A');
    assert.equal(j.zone.name, 'hardened-demo.example');
    assert.ok(j.checks.every((c) => c.status === 'pass'));
  } finally {
    await mock.close();
  }
});

test('audit: --fail-under exits 3 for CI; zone from CLOUDFLARE_ZONE_ID', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['audit', '--fail-under', '80'], { env: { CLOUDFLARE_ZONE_ID: RISKY } });
    assert.equal(r.code, 3);
    const bad = await cli(mock, ['audit', '--fail-under', 'abc'], { env: { CLOUDFLARE_ZONE_ID: RISKY } });
    assert.equal(bad.code, 2);
  } finally {
    await mock.close();
  }
});

test('audit: missing permission is reported as SKIP and excluded from the score', async () => {
  const mock = await mockFrom('hardened-zone.json', (s) => ({ ...s, force: { [`GET /zones/${HARDENED}/bot_management`]: 403 } }));
  try {
    const r = await cli(mock, ['audit', '--zone', HARDENED]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /\[SKIP\] Bot protection/);
    assert.match(r.stdout, /Bot Management Read/);
    assert.match(r.stdout, /Score: 100\/100/);
  } finally {
    await mock.close();
  }
});

test('audit: --no-dns skips live lookups', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['audit', '--zone', RISKY, '--no-dns']);
    assert.match(r.stdout, /\[SKIP\] Dangling CNAMEs/);
  } finally {
    await mock.close();
  }
});

test('evaluate: SSL full is a warning worth half points; mail-only DNS-only records only warn', () => {
  const okv = (value) => ({ ok: true, value: { value } });
  const r = evaluate({
    ssl: okv('full'), https: okv('on'), tls: okv('1.2'),
    bots: { ok: true, value: { fight_mode: true } }, dnssec: { ok: true, value: { status: 'active' } },
    waf: { ok: true, value: [{}] }, rl: { ok: true, value: [{}] },
    records: { ok: true, value: [
      { type: 'A', name: 'x.example', content: '198.51.100.1', proxied: true },
      { type: 'A', name: 'mail.x.example', content: '198.51.100.99', proxied: false },
    ] },
    resolved: {},
  });
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c.status]));
  assert.equal(by.ssl, 'warn');
  assert.equal(by.origin, 'warn');
  assert.equal(r.score, Math.round(((100 - 7.5 - 5) / 100) * 100));
});

test('audit: bad token gives a clear error and never echoes the token', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const secret = 'wrong-token-SHOULD-NOT-APPEAR-123456';
    const r = await cli(mock, ['audit', '--zone', RISKY], { env: { CLOUDFLARE_API_TOKEN: secret } });
    assert.equal(r.code, 1);
    assert.match(r.stderr, /401/);
    assert.ok(!r.stdout.includes(secret) && !r.stderr.includes(secret));
  } finally {
    await mock.close();
  }
});
