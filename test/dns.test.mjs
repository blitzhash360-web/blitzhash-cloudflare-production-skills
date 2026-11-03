import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli, mockFrom, RISKY, TEST_TOKEN } from './helpers.mjs';

const Z = ['--zone', 'demo-founder-app.example'];

test('dns add: dry run prints the exact request and sends no writes', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['dns', 'add', ...Z, '--type', 'A', '--name', 'api', '--content', '203.0.113.50']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /PLAN 1\/1: create A api\.demo-founder-app\.example -> 203\.0\.113\.50 \(proxied\)/);
    assert.match(r.stdout, new RegExp(`POST https://api\\.cloudflare\\.com/client/v4/zones/${RISKY}/dns_records`));
    assert.match(r.stdout, /"proxied": true/);
    assert.match(r.stdout, /DRY RUN: nothing was changed/);
    assert.match(r.stdout, /\$CLOUDFLARE_API_TOKEN/);
    assert.ok(!r.stdout.includes(TEST_TOKEN));
    assert.equal(mock.writes().length, 0);
  } finally {
    await mock.close();
  }
});

test('dns add --apply refuses without a TTY or --yes', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['dns', 'add', ...Z, '--type', 'A', '--name', 'api', '--content', '203.0.113.50', '--apply']);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Refusing to apply/);
    assert.equal(mock.writes().length, 0);
  } finally {
    await mock.close();
  }
});

test('dns add --apply with interactive "yes" creates the record; "no" aborts', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const no = await cli(mock, ['dns', 'add', ...Z, '--type', 'A', '--name', 'api', '--content', '203.0.113.50', '--apply'], { isTTY: true, input: 'no\n' });
    assert.match(no.stdout, /Aborted/);
    assert.equal(mock.writes().length, 0);
    const yes = await cli(mock, ['dns', 'add', ...Z, '--type', 'A', '--name', 'api', '--content', '203.0.113.50', '--apply'], { isTTY: true, input: 'yes\n' });
    assert.equal(yes.code, 0, yes.stderr);
    assert.match(yes.stdout, /APPLIED: create A api/);
    const w = mock.writes();
    assert.equal(w.length, 1);
    assert.deepEqual(w[0].body, { type: 'A', name: 'api.demo-founder-app.example', content: '203.0.113.50', ttl: 1, proxied: true });
    // idempotent re-run
    const again = await cli(mock, ['dns', 'add', ...Z, '--type', 'A', '--name', 'api', '--content', '203.0.113.50', '--apply', '--yes']);
    assert.match(again.stdout, /Already exists/);
    assert.equal(mock.writes().length, 1);
  } finally {
    await mock.close();
  }
});

test('dns subdomain picks CNAME for hostnames and warns about app hosts', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['dns', 'subdomain', ...Z, '--name', 'shop', '--target', 'cname.vercel-dns.example', '--proxied', 'false', '--apply', '--yes']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(mock.writes()[0].body, { type: 'CNAME', name: 'shop.demo-founder-app.example', content: 'cname.vercel-dns.example', ttl: 1, proxied: false });
    const r2 = await cli(mock, ['dns', 'subdomain', ...Z, '--name', 'docs', '--target', 'cname.vercel-dns.example']);
    assert.match(r2.stdout, /Vercel, Netlify/);
  } finally {
    await mock.close();
  }
});

test('dns update shows a diff and PATCHes only changed fields', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const dry = await cli(mock, ['dns', 'update', ...Z, '--name', 'staging', '--type', 'A', '--proxied', 'true']);
    assert.match(dry.stdout, /proxied: false -> true/);
    assert.equal(mock.writes().length, 0);
    const r = await cli(mock, ['dns', 'update', ...Z, '--name', 'staging', '--type', 'A', '--proxied', 'true', '--apply', '--yes']);
    assert.equal(r.code, 0, r.stderr);
    const w = mock.writes()[0];
    assert.equal(w.method, 'PATCH');
    assert.deepEqual(w.body, { proxied: true });
    const audit = await cli(mock, ['audit', ...Z]);
    assert.doesNotMatch(audit.stdout, /staging\.demo-founder-app\.example -> /);
  } finally {
    await mock.close();
  }
});

test('dns delete by name+type removes the dangling CNAME', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    const r = await cli(mock, ['dns', 'delete', ...Z, '--name', 'old-landing', '--type', 'CNAME', '--apply', '--yes']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /- CNAME old-landing\.demo-founder-app\.example -> deleted-project\.herokuapp\.example/);
    assert.equal(mock.writes()[0].method, 'DELETE');
    const audit = await cli(mock, ['audit', ...Z]);
    assert.match(audit.stdout, /\[PASS\] Dangling CNAMEs/);
  } finally {
    await mock.close();
  }
});

test('dns validation: bad IP, CNAME to IP, proxied TXT, unknown record', async () => {
  const mock = await mockFrom('risky-zone.json');
  try {
    assert.equal((await cli(mock, ['dns', 'add', ...Z, '--type', 'A', '--name', 'x', '--content', '999.1.1.1'])).code, 2);
    assert.equal((await cli(mock, ['dns', 'add', ...Z, '--type', 'CNAME', '--name', 'x', '--content', '203.0.113.5'])).code, 2);
    assert.equal((await cli(mock, ['dns', 'add', ...Z, '--type', 'TXT', '--name', 'x', '--content', 'hi', '--proxied', 'true'])).code, 2);
    assert.equal((await cli(mock, ['dns', 'delete', ...Z, '--name', 'nope', '--type', 'A'])).code, 2);
    assert.equal((await cli(mock, ['dns', 'add', ...Z, '--type', 'CNAME', '--name', 'www', '--content', 'other.example'])).code, 2, 'CNAME cannot share a name');
    assert.equal(mock.writes().length, 0);
  } finally {
    await mock.close();
  }
});

test('dns list paginates past 100 records', async () => {
  const mock = await mockFrom('risky-zone.json', (s) => {
    for (let i = 0; i < 130; i++) s.zoneData[RISKY].dns_records.push({ id: (0x9000 + i).toString(16).padStart(32, '0'), type: 'TXT', name: `t${i}.demo-founder-app.example`, content: 'x', proxied: false, ttl: 1 });
    return s;
  });
  try {
    const r = await cli(mock, ['dns', 'list', ...Z, '--json']);
    assert.equal(JSON.parse(r.stdout).length, 138);
  } finally {
    await mock.close();
  }
});
