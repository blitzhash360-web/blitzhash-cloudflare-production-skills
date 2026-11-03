import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli, mockFrom, RISKY, HARDENED } from './helpers.mjs';

test('waf add (no entry point yet): dry run plans creating the phase ruleset', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['waf', 'add', '--zone', RISKY, '--template', 'block-sensitive-files']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /create http_request_firewall_custom entry point ruleset/);
    assert.match(r.stdout, new RegExp(`POST https://api\\.cloudflare\\.com/client/v4/zones/${RISKY}/rulesets\\b`));
    assert.match(r.stdout, /DRY RUN/);
    assert.equal(mock.writes().length, 0);
    const a = await cli(mock, ['waf', 'add', '--zone', RISKY, '--template', 'block-sensitive-files', '--apply', '--yes']);
    assert.equal(a.code, 0, a.stderr);
    const w = mock.writes()[0];
    assert.equal(w.path, `/zones/${RISKY}/rulesets`);
    assert.equal(w.body.phase, 'http_request_firewall_custom');
    assert.equal(w.body.kind, 'zone');
    assert.equal(w.body.rules[0].action, 'block');
    assert.match(w.body.rules[0].expression, /"\/\.env"/);
    // second rule goes to the existing ruleset
    const b = await cli(mock, ['waf', 'add', '--zone', RISKY, '--template', 'challenge-admin', '--path', '/dashboard', '--apply', '--yes']);
    assert.equal(b.code, 0, b.stderr);
    const w2 = mock.writes()[1];
    assert.match(w2.path, /\/rulesets\/[a-f0-9]{32}\/rules$/);
    assert.equal(w2.body.expression, '(starts_with(http.request.uri.path, "/dashboard"))');
    assert.equal(w2.body.action, 'managed_challenge');
    const list = await cli(mock, ['waf', 'list', '--zone', RISKY]);
    assert.match(list.stdout, /BlitzHash: challenge-admin/);
  } finally {
    await mock.close();
  }
});

test('waf: duplicate description is skipped, bad input rejected, delete works', async () => {
  const mock = await mockFrom('hardened-zone.json');
  try {
    const dup = await cli(mock, ['waf', 'add', '--zone', HARDENED, '--template', 'block-sensitive-files', '--apply', '--yes']);
    assert.match(dup.stdout, /already exists/);
    assert.equal((await cli(mock, ['waf', 'add', '--zone', HARDENED, '--template', 'nope'])).code, 2);
    assert.equal((await cli(mock, ['waf', 'add', '--zone', HARDENED, '--expression', 'true', '--action', 'allow-all', '--description', 'x'])).code, 2);
    assert.equal((await cli(mock, ['waf', 'add', '--zone', HARDENED, '--template', 'challenge-countries', '--countries', 'USA'])).code, 2);
    assert.equal((await cli(mock, ['waf', 'add', '--zone', HARDENED, '--template', 'challenge-admin', '--path', '/x" or true'])).code, 2);
    const c = await cli(mock, ['waf', 'add', '--zone', HARDENED, '--template', 'challenge-countries', '--countries', 'aa,bb']);
    assert.match(c.stdout, /ip\.src\.country in \{\\"AA\\" \\"BB\\"\}/);
    assert.equal(mock.writes().length, 0);
    const del = await cli(mock, ['waf', 'delete', '--zone', HARDENED, '--rule-id', '0000000000000000000000000000c002', '--apply', '--yes']);
    assert.equal(del.code, 0, del.stderr);
    assert.equal(mock.writes()[0].method, 'DELETE');
    assert.equal(mock.writes()[0].path, `/zones/${HARDENED}/rulesets/0000000000000000000000000000f001/rules/0000000000000000000000000000c002`);
  } finally {
    await mock.close();
  }
});

test('ratelimit add protect-login: correct ratelimit object, free-plan note', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const note = await cli(mock, ['ratelimit', 'add', '--zone', RISKY, '--template', 'protect-login', '--period', '60']);
    assert.match(note.stdout, /Free plan/);
    const r = await cli(mock, ['ratelimit', 'add', '--zone', RISKY, '--template', 'protect-login', '--apply', '--yes']);
    assert.equal(r.code, 0, r.stderr);
    const w = mock.writes()[0];
    assert.equal(w.body.phase, 'http_ratelimit');
    assert.deepEqual(w.body.rules[0].ratelimit, { characteristics: ['cf.colo.id', 'ip.src'], period: 10, requests_per_period: 5, mitigation_timeout: 10 });
    const audit = await cli(mock, ['audit', '--zone', RISKY]);
    assert.match(audit.stdout, /\[PASS\] Rate limiting/);
  } finally {
    await mock.close();
  }
});

test('ratelimit: --path builds an expression; invalid numbers rejected', async () => {
  const mock = await mockFrom('hardened-zone.json');
  try {
    const r = await cli(mock, ['ratelimit', 'add', '--zone', HARDENED, '--path', '/api/upload*', '--requests', '20', '--period', '60', '--timeout', '600', '--apply', '--yes']);
    assert.equal(r.code, 0, r.stderr);
    const w = mock.writes()[0];
    assert.match(w.path, /rulesets\/0000000000000000000000000000f002\/rules$/);
    assert.equal(w.body.expression, '(http.request.uri.path wildcard "/api/upload*")');
    assert.equal(w.body.ratelimit.period, 60);
    assert.equal((await cli(mock, ['ratelimit', 'add', '--zone', HARDENED, '--path', '/x', '--period', '7'])).code, 2);
    assert.equal((await cli(mock, ['ratelimit', 'add', '--zone', HARDENED, '--path', '/x', '--requests', '-1'])).code, 2);
    assert.equal((await cli(mock, ['ratelimit', 'add', '--zone', HARDENED, '--path', '/x', '--template', 'protect-api'])).code, 2);
  } finally {
    await mock.close();
  }
});
