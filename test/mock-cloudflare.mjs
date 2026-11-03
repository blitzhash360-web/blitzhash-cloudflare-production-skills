// Stateful local mock of the Cloudflare API v4 endpoints these scripts use.
// Response shapes follow https://developers.cloudflare.com/api/ ({ success, errors, messages, result, result_info }).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export const TEST_TOKEN = 'test-token-NOT-REAL-0123456789abcdef';

const ok = (result, extra = {}) => ({ status: 200, json: { success: true, errors: [], messages: [], result, ...extra } });
const fail = (status, code, message) => ({ status, json: { success: false, errors: [{ code, message }], messages: [], result: null } });
const id = () => randomBytes(16).toString('hex');

export function loadFixture(path) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), 'utf8'));
}

export async function startMock(state) {
  state = structuredClone(state);
  state.rulesets ||= {};
  state.widgets ||= [];
  state.force ||= {};
  const requests = [];

  function paginate(list, url) {
    const perPage = Number(url.searchParams.get('per_page') || 20);
    const page = Number(url.searchParams.get('page') || 1);
    const slice = list.slice((page - 1) * perPage, page * perPage);
    return ok(slice, { result_info: { page, per_page: perPage, count: slice.length, total_count: list.length, total_pages: Math.max(1, Math.ceil(list.length / perPage)) } });
  }

  function route(method, path, url, body) {
    const key = `${method} ${path}`;
    if (state.force[key]) return fail(state.force[key], 10000, 'Authentication error');
    let m;
    if (method === 'GET' && path === '/user/tokens/verify') return ok({ id: 'tok', status: 'active' });
    if (method === 'GET' && path === '/zones') {
      const name = url.searchParams.get('name');
      return paginate(state.zones.filter((z) => !name || z.name === name), url);
    }
    if ((m = path.match(/^\/zones\/([a-f0-9]{32})(\/.*)?$/))) {
      const zone = state.zones.find((z) => z.id === m[1]);
      if (!zone) return fail(404, 7003, 'Could not route to /zones/' + m[1] + ', perhaps your object identifier is invalid?');
      const rest = m[2] || '';
      const zs = state.zoneData[zone.id];
      if (method === 'GET' && rest === '') return ok(zone);
      if (method === 'GET' && (m = rest.match(/^\/settings\/([a-z_0-9]+)$/))) {
        if (!(m[1] in zs.settings)) return fail(404, 1003, 'Invalid or missing zone setting');
        return ok({ id: m[1], value: zs.settings[m[1]], editable: true });
      }
      if (method === 'GET' && rest === '/bot_management') return ok(zs.bot_management);
      if (method === 'GET' && rest === '/dnssec') return ok(zs.dnssec);
      if (method === 'GET' && (m = rest.match(/^\/rulesets\/phases\/([a-z_]+)\/entrypoint$/))) {
        const rs = Object.values(state.rulesets).find((r) => r.zone === zone.id && r.phase === m[1]);
        if (!rs) return fail(404, 10003, 'could not find entrypoint ruleset in the ' + m[1] + ' phase');
        return ok(publicRs(rs));
      }
      if (method === 'POST' && rest === '/rulesets') {
        if (Object.values(state.rulesets).find((r) => r.zone === zone.id && r.phase === body.phase)) return fail(400, 20217, 'entry point ruleset already exists');
        if (body.kind !== 'zone' || !body.phase || !Array.isArray(body.rules)) return fail(400, 20021, 'invalid ruleset');
        const rs = { id: id(), zone: zone.id, name: body.name, kind: 'zone', phase: body.phase, rules: body.rules.map((r) => validateRule(body.phase, r)) };
        if (rs.rules.some((r) => r.error)) return fail(400, 20021, rs.rules.find((r) => r.error).error);
        state.rulesets[rs.id] = rs;
        return ok(publicRs(rs));
      }
      if (method === 'POST' && (m = rest.match(/^\/rulesets\/([a-f0-9]{32})\/rules$/))) {
        const rs = state.rulesets[m[1]];
        if (!rs) return fail(404, 10003, 'ruleset not found');
        const rule = validateRule(rs.phase, body);
        if (rule.error) return fail(400, 20021, rule.error);
        rs.rules.push(rule);
        return ok(publicRs(rs));
      }
      if (method === 'DELETE' && (m = rest.match(/^\/rulesets\/([a-f0-9]{32})\/rules\/([a-f0-9]{32})$/))) {
        const rs = state.rulesets[m[1]];
        if (!rs || !rs.rules.find((r) => r.id === m[2])) return fail(404, 10003, 'rule not found');
        rs.rules = rs.rules.filter((r) => r.id !== m[2]);
        return ok(publicRs(rs));
      }
      if (method === 'GET' && rest === '/dns_records') {
        const name = url.searchParams.get('name');
        const type = url.searchParams.get('type');
        return paginate(zs.dns_records.filter((r) => (!name || r.name === name) && (!type || r.type === type)), url);
      }
      if (method === 'POST' && rest === '/dns_records') {
        if (!body.type || !body.name || !body.content) return fail(400, 9000, 'DNS name is invalid.');
        const rec = { id: id(), ...body, proxiable: ['A', 'AAAA', 'CNAME'].includes(body.type), proxied: body.proxied ?? false };
        zs.dns_records.push(rec);
        return ok(rec);
      }
      if ((m = rest.match(/^\/dns_records\/([a-f0-9]{32})$/))) {
        const rec = zs.dns_records.find((r) => r.id === m[1]);
        if (!rec) return fail(404, 81044, 'Record does not exist.');
        if (method === 'GET') return ok(rec);
        if (method === 'PATCH') {
          Object.assign(rec, body);
          return ok(rec);
        }
        if (method === 'DELETE') {
          zs.dns_records = zs.dns_records.filter((r) => r !== rec);
          return ok({ id: rec.id });
        }
      }
    }
    if ((m = path.match(/^\/accounts\/([a-f0-9]{32})\/challenges\/widgets$/))) {
      if (m[1] !== state.accountId) return fail(403, 10000, 'Authentication error');
      if (method === 'GET') return paginate(state.widgets, url);
      if (method === 'POST') {
        if (!body.name || !Array.isArray(body.domains) || !body.mode) return fail(400, 10400, 'invalid widget');
        const w = { sitekey: '0x4AAAAAAA' + randomBytes(6).toString('hex').toUpperCase(), secret: '0x4AAAAAAA' + randomBytes(16).toString('hex'), ...body, created_on: new Date().toISOString() };
        state.widgets.push(w);
        return ok(w);
      }
    }
    return fail(404, 7000, `No route for that URI (${method} ${path})`);
  }

  function validateRule(phase, r) {
    if (!r.expression || !r.action) return { error: 'rule needs expression and action' };
    if (phase === 'http_ratelimit') {
      const rl = r.ratelimit;
      if (!rl || !Array.isArray(rl.characteristics) || !rl.characteristics.includes('cf.colo.id')) return { error: "'ratelimit.characteristics' must include cf.colo.id" };
      if (!Number.isInteger(rl.period) || !Number.isInteger(rl.requests_per_period)) return { error: 'invalid ratelimit' };
    }
    return { id: id(), version: '1', enabled: true, ...r, last_updated: '2026-11-03T00:00:00Z' };
  }
  const publicRs = (rs) => ({ id: rs.id, name: rs.name, kind: rs.kind, phase: rs.phase, rules: rs.rules });

  function siteverify(form) {
    // Cloudflare's documented dummy secrets: 1x...AA always passes, 2x...AA always fails.
    const secret = form.get('secret');
    const response = form.get('response');
    if (!secret) return { success: false, 'error-codes': ['missing-input-secret'] };
    if (!response) return { success: false, 'error-codes': ['missing-input-response'] };
    if (secret.startsWith('2x')) return { success: false, 'error-codes': ['invalid-input-response'] };
    if (response === 'expired-token') return { success: false, 'error-codes': ['timeout-or-duplicate'] };
    return { success: true, 'error-codes': [], hostname: 'demo-founder-app.example', action: form.get('response') === 'wrong-action' ? 'login' : 'contact', challenge_ts: '2026-11-03T00:00:00Z' };
  }

  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://localhost');
      let path = url.pathname.replace(/^\/client\/v4/, '');
      if (path === '/turnstile/v0/siteverify') {
        const form = new URLSearchParams(raw);
        requests.push({ method: req.method, path, form: Object.fromEntries(form) });
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(siteverify(form)));
      }
      let body;
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        res.writeHead(400);
        return res.end('{}');
      }
      requests.push({ method: req.method, path, query: Object.fromEntries(url.searchParams), body, auth: req.headers.authorization });
      let out;
      if (req.headers.authorization !== `Bearer ${TEST_TOKEN}`) out = fail(401, 10000, 'Authentication error');
      else out = route(req.method, path, url, body);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.json));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/client/v4`;
  return {
    base,
    origin: `http://127.0.0.1:${server.address().port}`,
    state,
    requests,
    writes: () => requests.filter((r) => r.method !== 'GET'),
    close: () => new Promise((r) => server.close(r)),
  };
}
