// Helpers for zone phase entry point rulesets (WAF custom rules, rate limiting rules).
import { UsageError } from './api.mjs';

export async function getEntrypoint(client, zoneId, phase) {
  const { status, data } = await client.request('GET', `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`, {
    allowStatus: [404],
  });
  if (status === 404) return null;
  return data.result;
}

/**
 * Plan adding one rule, following Cloudflare's documented flow:
 *  - entry point exists  -> POST /zones/:zone/rulesets/:ruleset_id/rules  (appends at the end)
 *  - entry point missing -> POST /zones/:zone/rulesets  (create the phase entry point with this rule)
 * Returns null when a rule with the same description already exists (idempotent).
 */
export function planAddRule(entrypoint, zoneId, phase, rule, label) {
  if (entrypoint) {
    const dup = (entrypoint.rules || []).find((r) => r.description === rule.description);
    if (dup) return { duplicate: dup };
    return {
      method: 'POST',
      path: `/zones/${zoneId}/rulesets/${entrypoint.id}/rules`,
      body: rule,
      summary: `add ${label} "${rule.description}" to existing ${phase} ruleset`,
    };
  }
  return {
    method: 'POST',
    path: `/zones/${zoneId}/rulesets`,
    body: { name: `default ${phase}`, kind: 'zone', phase, rules: [rule] },
    summary: `create ${phase} entry point ruleset with ${label} "${rule.description}"`,
  };
}

export function planDeleteRule(entrypoint, zoneId, ruleId, label) {
  if (!ruleId) throw new UsageError('--rule-id is required (see the list command).');
  const rule = entrypoint && (entrypoint.rules || []).find((r) => r.id === ruleId);
  if (!rule) throw new UsageError(`No ${label} with id ${ruleId} in this zone.`);
  return {
    method: 'DELETE',
    path: `/zones/${zoneId}/rulesets/${entrypoint.id}/rules/${ruleId}`,
    diff: [`- [${rule.action}] ${rule.description || '(no description)'}: ${rule.expression}`],
    summary: `delete ${label} "${rule.description || ruleId}"`,
  };
}

export function printRules(ctx, entrypoint, extra = () => '') {
  const rules = (entrypoint && entrypoint.rules) || [];
  if (!rules.length) {
    ctx.out('No rules in this phase yet.');
    return;
  }
  for (const r of rules) {
    ctx.out(`${r.enabled === false ? 'off' : 'on '} ${String(r.action).padEnd(18)} ${r.description || '(no description)'}  ${r.id}`);
    ctx.out(`    ${r.expression}${extra(r)}`);
  }
}
