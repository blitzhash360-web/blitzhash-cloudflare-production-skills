// Hostname existence checks for the dangling-CNAME audit.
import { Resolver } from 'node:dns/promises';
import { readFileSync } from 'node:fs';

/** Returns true (resolves), false (NXDOMAIN / no records), or null (could not tell). */
export function systemResolver({ timeout = 3000 } = {}) {
  const r = new Resolver({ timeout, tries: 2 });
  return {
    async exists(host) {
      let sawNoData = false;
      for (const fn of ['resolve4', 'resolve6', 'resolveCname']) {
        try {
          const res = await r[fn](host);
          if (res && res.length) return true;
        } catch (e) {
          if (e.code === 'ENOTFOUND') return false;
          if (e.code === 'ENODATA') {
            sawNoData = true;
            continue;
          }
          return null;
        }
      }
      return sawNoData ? false : null;
    },
  };
}

/** Offline resolver backed by a JSON map { "host": true|false }, used by tests and demos. */
export function fixtureResolver(path) {
  const map = JSON.parse(readFileSync(path, 'utf8'));
  return {
    async exists(host) {
      const key = host.replace(/\.$/, '').toLowerCase();
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
    },
  };
}

export function resolverFor(ctx) {
  if (ctx.resolver) return ctx.resolver;
  if (ctx.env.CF_SKILLS_DNS_FIXTURE) return fixtureResolver(ctx.env.CF_SKILLS_DNS_FIXTURE);
  return systemResolver();
}
