import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { COMMANDS } from '../bin/cf-skills.mjs';
import { cli } from './helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (args, env = {}) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });

test('every command --help works through bin and directly (subprocess, no token needed)', () => {
  const top = run(['bin/cf-skills.mjs', '--help']);
  assert.equal(top.status, 0);
  for (const name of Object.keys(COMMANDS)) {
    const r = run(['bin/cf-skills.mjs', name, '--help']);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.match(r.stdout, /Usage/);
    const file = `scripts/${name}.mjs`;
    const d = run([file, '--help']);
    assert.equal(d.status, 0, `${file}: ${d.stderr}`);
    assert.match(d.stdout, /Usage/);
  }
});

test('missing token: exit 2 with guidance, no request made', () => {
  const r = run(['bin/cf-skills.mjs', 'audit', '--zone', 'demo.example']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /CLOUDFLARE_API_TOKEN is not set/);
});

test('unknown command / unknown flag are usage errors', async () => {
  assert.equal((await cli(null, ['nope'])).code, 2);
  assert.equal((await cli(null, ['audit', '--token', 'abc'])).code, 2, 'tokens are never accepted as flags');
});

test('skills and cursor rules have valid frontmatter and reference real commands', () => {
  const skills = readdirSync(new URL('../skills/', import.meta.url));
  assert.ok(skills.length >= 6);
  for (const s of skills) {
    const md = readFileSync(new URL(`../skills/${s}/SKILL.md`, import.meta.url), 'utf8');
    const fm = md.match(/^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/);
    assert.ok(fm, `${s} frontmatter`);
    assert.equal(fm[1], s);
    assert.ok(fm[2].length <= 1024);
    for (const [, cmd] of md.matchAll(/cf-skills ([a-z-]+)/g)) assert.ok(cmd in COMMANDS, `${s}: unknown command ${cmd}`);
  }
  for (const f of readdirSync(new URL('../.cursor/rules/', import.meta.url))) {
    const md = readFileSync(new URL(`../.cursor/rules/${f}`, import.meta.url), 'utf8');
    assert.match(md, /^---\ndescription: .+\n(globs: .*\n)?alwaysApply: (true|false)\n---\n/, f);
  }
});
