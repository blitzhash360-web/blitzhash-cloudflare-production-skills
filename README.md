# BlitzHash Production Skills for Cloudflare

**Let Cursor, Claude Code or any AI agent audit and harden your Cloudflare domain safely: every change is a dry run until you say yes.**

[![License: MIT](https://img.shields.io/badge/license-MIT-teal.svg)](LICENSE)
[![CI](https://github.com/blitzhash360-web/blitzhash-cloudflare-production-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/blitzhash360-web/blitzhash-cloudflare-production-skills/actions/workflows/ci.yml)
[![GitHub stars](https://img.shields.io/github/stars/blitzhash360-web/blitzhash-cloudflare-production-skills?style=social)](https://github.com/blitzhash360-web/blitzhash-cloudflare-production-skills/stargazers)

An agent skills pack (Claude-style `SKILL.md` + Cursor rules + `AGENTS.md`) and a zero-dependency Node CLI that calls the official Cloudflare API v4 to manage **WAF custom rules, rate limiting, Turnstile, DNS records, subdomains** and get a **domain/zone overview**, plus a read-only **security audit with a score out of 100**.

Built for founders shipping apps with Lovable, Bolt, Replit, Cursor or v0 who put their domain on Cloudflare and want an agent to do the setup without handing it a dangerous key.

![cf-skills audit output on a demo zone](assets/audit-demo.png)
<sub>Audit of a fake demo zone (`npm run demo`). Data is made up; requests go to a local mock.</sub>

## Using an AI coding agent? Paste this prompt

```text
Set up https://github.com/blitzhash360-web/blitzhash-cloudflare-production-skills for this project and audit my Cloudflare domain (token stays in my .env, dry runs before any change) by following its AGENTS.md completely (every step, not just the install), then run the verification steps and tell me the results.
```

Works with Cursor, Claude Code, Codex, Copilot, Windsurf and other agents that read [`AGENTS.md`](AGENTS.md), which holds the full step-by-step procedure, a Definition of done and rollback steps.

## Quick start (3 steps)

```bash
# 1. Get it (Node 18.17+, no dependencies)
git clone https://github.com/blitzhash360-web/blitzhash-cloudflare-production-skills && cd blitzhash-cloudflare-production-skills

# 2. Add a READ-ONLY scoped token (how: docs/TOKEN-PERMISSIONS.md)
cp .env.example .env   # then set CLOUDFLARE_API_TOKEN=... (.env is git-ignored)

# 3. Audit your domain (only GET requests, changes nothing)
node bin/cf-skills.mjs audit --zone yourdomain.com
```

No Cloudflare account handy? Try it in 10 seconds with no clone and no token (fake data, local mock):

```bash
npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills demo
```

Use it from an agent: copy `skills/cloudflare-*` into `.claude/skills/` or `.agents/skills/`, and `.cursor/rules/cloudflare-*.mdc` into your project's `.cursor/rules/` (exact commands: [AGENTS.md, Step 3](AGENTS.md#step-3--install-skills-and-rules-into-the-project)), then ask: *"Audit my Cloudflare domain and fix the worst issue."*

## What each skill does

| Skill | Command | What it does |
|---|---|---|
| `cloudflare-zone-audit` | `audit` | Read-only check of SSL/TLS mode, Always Use HTTPS, minimum TLS, WAF custom rules, rate limiting, Bot Fight Mode, DNSSEC, DNS-only records **exposing your origin IP**, and **dangling CNAMEs**. Plain-English findings, a fix for each, score /100. `--json` and `--fail-under` for CI. |
| `cloudflare-waf-rules` | `waf` | Add WAF custom rules from safe templates (`block-sensitive-files` for `/.env` `/.git/` probes, `block-wordpress-probes`, `challenge-admin`, `challenge-countries`, `challenge-empty-user-agent`) or your own expression. List and delete. |
| `cloudflare-rate-limiting` | `ratelimit` | Per-IP limits on login and API routes (`protect-login`, `protect-api`, or any `--path`), within your plan's limits. |
| `cloudflare-turnstile` | `turnstile` | Create a Turnstile widget, print the form snippet, and verify tokens **server-side** with a tested `siteverify` helper (Next.js, Express, Workers). The secret is never printed. |
| `cloudflare-dns-records` | `dns` | List/add/update/delete records, one-line `subdomain` setup, proxy on/off, with a before/after diff. |
| `cloudflare-zones-overview` | `zones` | Your domains, status, plan, nameservers, record summary. |

Run `node bin/cf-skills.mjs <command> --help` for every flag.

## Safety model

- **Scoped token only, from your environment.** `CLOUDFLARE_API_TOKEN` comes from env or a git-ignored `.env`. There is no `--token` flag, errors are redacted, and [docs/TOKEN-PERMISSIONS.md](docs/TOKEN-PERMISSIONS.md) lists the exact minimal permissions (read-only for audits).
- **Dry run by default.** Writes print the exact method, URL, JSON body, diff and equivalent `curl`, and change nothing.
- **Explicit confirm.** `--apply` asks you to type `yes`; non-interactive shells (agents, CI) also need `--yes`, which agents are told to add only after you approve the plan in chat.
- **Idempotent.** Re-running an add is a no-op; deletes need an exact match.
- **Tested.** `npm test` covers every command against a local mock of the Cloudflare API (no real account touched), and CI runs it on Node 18, 20 and 22.

More in [docs/SAFETY.md](docs/SAFETY.md).

```text
$ node bin/cf-skills.mjs waf add --zone yourdomain.com --template block-sensitive-files
PLAN 1/1: create http_request_firewall_custom entry point ruleset with WAF custom rule "BlitzHash: block-sensitive-files"
  POST https://api.cloudflare.com/client/v4/zones/<zone-id>/rulesets
  ...
DRY RUN: nothing was changed. Re-run with --apply to make this change (you will be asked to confirm).
```

## Going to production? What this doesn't cover

These scripts get the basics right. A production setup for a real business also needs:

- **Full WAF tuning on real traffic**: managed rulesets, sensitivity, skip rules for your webhooks and payment callbacks.
- **False-positive review**: reading Security Events so real customers aren't challenged or blocked.
- **Origin lockdown**: firewall your server to Cloudflare IPs, Authenticated Origin Pulls (mTLS), or Cloudflare Tunnel so the origin has no public IP at all.
- **DDoS runbooks**: who does what when an attack starts, Under Attack mode, emergency rules.
- **Cache strategy**: cache rules, purge workflow, keeping private pages out of the cache.
- **Zero Trust for admin**: Cloudflare Access in front of admin panels, staging and dashboards.
- **Monitoring and alerting**: notifications for origin errors, traffic spikes, certificate expiry.
- **Cost review**: plan fit, add-ons you pay for but don't use, egress your origin still pays for.

Want a senior team to look at yours? Book a 15-minute launch review at **[blitzhash.com/check](https://blitzhash.com/check?utm_source=github&utm_medium=readme&utm_campaign=blitzhash-cloudflare-production-skills)**.

## Project layout

```
skills/<name>/SKILL.md      Agent skills (frontmatter: name + description)
.cursor/rules/*.mdc         Cursor rules (generated from skills: node scripts/build-cursor-rules.mjs)
AGENTS.md, CLAUDE.md        Instructions for coding agents
bin/cf-skills.mjs           CLI entry point
scripts/*.mjs               audit, zones, dns, waf, ratelimit, turnstile, verify-token
snippets/turnstile/         widget.html, siteverify.mjs, Next.js / Express / Workers examples
docs/                       TOKEN-PERMISSIONS.md, SAFETY.md
test/                       node:test suite + local mock Cloudflare API + fake fixtures
```

## Credits

- Endpoints and request shapes follow the official [Cloudflare API docs](https://developers.cloudflare.com/api/): [Rulesets API](https://developers.cloudflare.com/ruleset-engine/rulesets-api/) (`http_request_firewall_custom`, `http_ratelimit` phases), [DNS records](https://developers.cloudflare.com/dns/manage-dns-records/), zone settings, [Turnstile widget API](https://developers.cloudflare.com/turnstile/get-started/widget-management/api/) and [server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), and [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/).
- Inspired by Cloudflare's own agent tooling: [cloudflare/skills](https://github.com/cloudflare/skills) and the [Cloudflare MCP servers](https://github.com/cloudflare/mcp-server-cloudflare). No code from those projects is included here; this repo is an independent implementation.
- Skill format follows the open [Agent Skills](https://agentskills.io) `SKILL.md` convention.

## Trademark notice

Cloudflare, Turnstile and related marks are trademarks of Cloudflare, Inc. This project is independent and is not affiliated with, endorsed by or sponsored by Cloudflare, Inc. "for Cloudflare" only describes what the tools work with.

## License

MIT © BlitzHash. See [LICENSE](LICENSE).

---

Want a person to read your results? 15-minute launch review: [blitzhash.com/check?utm_source=github&utm_medium=readme&utm_campaign=blitzhash-cloudflare-production-skills](https://blitzhash.com/check?utm_source=github&utm_medium=readme&utm_campaign=blitzhash-cloudflare-production-skills)
