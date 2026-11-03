import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { main } from '../bin/cf-skills.mjs';
import { startMock, loadFixture, TEST_TOKEN } from './mock-cloudflare.mjs';

export const RESOLVER_FIXTURE = fileURLToPath(new URL('./fixtures/dns-resolver.json', import.meta.url));
export const RISKY = '00000000000000000000000000000001';
export const HARDENED = '00000000000000000000000000000002';
export const ACCOUNT = '00000000000000000000000000000a11';
export { TEST_TOKEN, startMock, loadFixture };

export async function mockFrom(fixture, patch = (s) => s) {
  return startMock(patch(loadFixture(fixture)));
}

export async function cli(mock, argv, { env = {}, isTTY = false, input = '', cwd } = {}) {
  const outLines = [];
  const errLines = [];
  const code = await main(argv, {
    env: { CLOUDFLARE_API_TOKEN: TEST_TOKEN, CLOUDFLARE_API_BASE: mock ? mock.base : 'http://127.0.0.1:9', CF_SKILLS_DNS_FIXTURE: RESOLVER_FIXTURE, ...env },
    out: (s = '') => outLines.push(s),
    err: (s = '') => errLines.push(s),
    isTTY,
    stdin: Readable.from([input]),
    cwd,
  });
  return { code, stdout: outLines.join('\n'), stderr: errLines.join('\n') };
}
