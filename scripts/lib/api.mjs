// Minimal Cloudflare API v4 client. Zero dependencies (Node 18+ global fetch).
// The token is only ever read from the environment and is never printed.

export const DEFAULT_BASE = 'https://api.cloudflare.com/client/v4';
export const PUBLIC_BASE = DEFAULT_BASE; // used when printing plans, so output never shows a test/mock URL by surprise

export class ConfigError extends Error {}
export class UsageError extends Error {}
export class CloudflareError extends Error {
  constructor(message, { status, errors } = {}) {
    super(message);
    this.status = status;
    this.errors = errors || [];
  }
}

export function redact(text, token) {
  let s = String(text);
  if (token && token.length >= 4) s = s.split(token).join('[REDACTED]');
  return s.replace(/Bearer\s+[A-Za-z0-9._\-]{8,}/g, 'Bearer [REDACTED]');
}

export function getConfig(env = process.env) {
  return {
    token: env.CLOUDFLARE_API_TOKEN || '',
    zone: env.CLOUDFLARE_ZONE_ID || '',
    accountId: env.CLOUDFLARE_ACCOUNT_ID || '',
    base: (env.CLOUDFLARE_API_BASE || DEFAULT_BASE).replace(/\/+$/, ''),
  };
}

export function createClient({ token, base = DEFAULT_BASE, fetchImpl = globalThis.fetch } = {}) {
  if (!token) {
    throw new ConfigError(
      'CLOUDFLARE_API_TOKEN is not set. Create a scoped API token (see docs/TOKEN-PERMISSIONS.md) ' +
        'and export it in your shell or put it in a git-ignored .env file. Never paste it into chat or commit it.'
    );
  }
  base = base.replace(/\/+$/, '');

  async function request(method, path, { query, body, allowStatus = [] } = {}) {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'blitzhash-cloudflare-production-skills/1.0',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new CloudflareError(redact(`${method} ${path} failed: network error (${e.message})`, token), {});
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (allowStatus.includes(res.status)) return { status: res.status, data };
    if (!res.ok || (data && data.success === false)) {
      const errs = (data && data.errors) || [];
      const detail = errs.map((e) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${res.status}`;
      let hint = '';
      if (res.status === 401 || res.status === 403) {
        hint = ' (the token is missing a permission for this call; see docs/TOKEN-PERMISSIONS.md)';
      }
      throw new CloudflareError(redact(`${method} ${path} failed (${res.status}): ${detail}${hint}`, token), {
        status: res.status,
        errors: errs,
      });
    }
    return { status: res.status, data };
  }

  async function get(path, opts) {
    const { data } = await request('GET', path, opts);
    return data ? data.result : null;
  }

  async function paginate(path, query = {}, perPage = 100) {
    const out = [];
    for (let page = 1; page < 1000; page++) {
      const { data } = await request('GET', path, { query: { ...query, page, per_page: perPage } });
      const items = (data && data.result) || [];
      out.push(...items);
      const info = data && data.result_info;
      if (!info || !items.length || page >= (info.total_pages || 1)) break;
    }
    return out;
  }

  return { request, get, paginate, base };
}

const ZONE_ID_RE = /^[a-f0-9]{32}$/i;

/** Resolve --zone (a 32-char zone ID or a domain name) to { id, name, plan }. */
export async function resolveZone(client, zone) {
  if (!zone) {
    throw new UsageError('No zone given. Pass --zone <domain or zone id> or set CLOUDFLARE_ZONE_ID.');
  }
  if (ZONE_ID_RE.test(zone)) {
    const z = await client.get(`/zones/${zone}`);
    return { id: z.id, name: z.name, plan: z.plan && z.plan.name, raw: z };
  }
  const list = await client.paginate('/zones', { name: zone.toLowerCase() }, 50);
  if (!list.length) throw new UsageError(`No zone named "${zone}" is visible to this token.`);
  const z = list[0];
  return { id: z.id, name: z.name, plan: z.plan && z.plan.name, raw: z };
}
