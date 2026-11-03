import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cli, mockFrom, ACCOUNT, RISKY } from './helpers.mjs';
import { verifyTurnstile } from '../snippets/turnstile/siteverify.mjs';

test('turnstile create: dry run, then apply masks the secret and writes it only to --secret-out', async () => {
  const mock = await mockFrom('risky-zone.json');
  const dir = mkdtempSync(join(tmpdir(), 'cfskills-'));
  writeFileSync(join(dir, '.gitignore'), '.env.local\n');
  try {
    const dry = await cli(mock, ['turnstile', 'create', '--account', ACCOUNT, '--name', 'Contact form', '--domains', 'demo-founder-app.example']);
    assert.match(dry.stdout, /challenges\/widgets/);
    assert.equal(mock.writes().length, 0);
    const r = await cli(mock, ['turnstile', 'create', '--name', 'Contact form', '--domains', 'demo-founder-app.example,www.demo-founder-app.example', '--secret-out', '.env.local', '--apply', '--yes'], { env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT }, cwd: dir });
    assert.equal(r.code, 0, r.stderr);
    const w = mock.state.widgets[0];
    assert.deepEqual(mock.writes()[0].body, { name: 'Contact form', domains: ['demo-founder-app.example', 'www.demo-founder-app.example'], mode: 'managed' });
    assert.ok(r.stdout.includes(w.sitekey));
    assert.ok(!r.stdout.includes(w.secret), 'secret must not be printed');
    assert.doesNotMatch(r.stdout, /WARNING: make sure/);
    assert.equal(readFileSync(join(dir, '.env.local'), 'utf8'), `TURNSTILE_SECRET_KEY=${w.secret}\n`);
    assert.equal(statSync(join(dir, '.env.local')).mode & 0o077, 0);
    const list = await cli(mock, ['turnstile', 'list', '--account', ACCOUNT]);
    assert.match(list.stdout, /Contact form/);
  } finally {
    await mock.close();
  }
});

test('turnstile: validation and snippets', async () => {
  assert.equal((await cli(null, ['turnstile', 'create', '--account', ACCOUNT, '--name', 'x', '--domains', 'https://x.example'])).code, 2);
  assert.equal((await cli(null, ['turnstile', 'list'])).code, 2, 'needs account');
  const s = await cli(null, ['turnstile', 'snippet', '--framework', 'html', '--sitekey', '0x4AAAAAAADEMO']);
  assert.match(s.stdout, /data-sitekey="0x4AAAAAAADEMO"/);
  const n = await cli(null, ['turnstile', 'snippet', '--framework', 'next']);
  assert.match(n.stdout, /verifyTurnstile/);
  assert.equal((await cli(null, ['turnstile', 'snippet', '--framework', 'php'])).code, 2);
});

test('siteverify snippet: pass, fail, hostname/action mismatch, missing token, fail-closed on network error', async () => {
  const mock = await mockFrom('risky-zone.json');
  const endpoint = `${mock.origin}/turnstile/v0/siteverify`;
  try {
    const pass = await verifyTurnstile({ token: 'tok', secret: '1x0000000000000000000000000000000AA', remoteip: '203.0.113.7', endpoint, expectedHostname: 'demo-founder-app.example', expectedAction: 'contact' });
    assert.equal(pass.success, true);
    const sent = mock.requests.at(-1).form;
    assert.deepEqual(sent, { secret: '1x0000000000000000000000000000000AA', response: 'tok', remoteip: '203.0.113.7' });
    assert.deepEqual((await verifyTurnstile({ token: 'tok', secret: '2x0000000000000000000000000000000AA', endpoint })).errorCodes, ['invalid-input-response']);
    assert.deepEqual((await verifyTurnstile({ token: 'tok', secret: '1x0', endpoint, expectedHostname: 'evil.example' })).errorCodes, ['hostname-mismatch']);
    assert.deepEqual((await verifyTurnstile({ token: 'wrong-action', secret: '1x0', endpoint, expectedAction: 'contact' })).errorCodes, ['action-mismatch']);
    assert.deepEqual((await verifyTurnstile({ token: '', secret: '1x0', endpoint })).errorCodes, ['missing-input-response']);
    assert.deepEqual((await verifyTurnstile({ token: 'x'.repeat(3000), secret: '1x0', endpoint })).errorCodes, ['invalid-input-response']);
    assert.deepEqual((await verifyTurnstile({ token: 'tok', secret: '1x0', endpoint: 'http://127.0.0.1:9/nope', timeoutMs: 2000 })).errorCodes, ['internal-error']);
    await assert.rejects(verifyTurnstile({ token: 'tok', secret: '', endpoint }), /TURNSTILE_SECRET_KEY/);
  } finally {
    await mock.close();
  }
});

test('zones list/show and verify-token', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const l = await cli(mock, ['zones', 'list']);
    assert.match(l.stdout, /demo-founder-app\.example\s+active\s+Free Website/);
    const s = await cli(mock, ['zones', 'show', '--zone', RISKY]);
    assert.match(s.stdout, /DNS records: 8 \(2 proxied\)/);
    assert.match(s.stdout, /ada\.ns\.cloudflare\.com/);
    const v = await cli(mock, ['verify-token']);
    assert.equal(v.code, 0);
    assert.match(v.stdout, /Token status: active/);
    assert.equal((await cli(mock, ['zones', 'show', '--zone', 'unknown.example'])).code, 2);
  } finally {
    await mock.close();
  }
});
