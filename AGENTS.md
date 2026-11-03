# AGENTS.md: BlitzHash Production Skills for Cloudflare

Instructions for AI coding agents (Claude Code, Cursor, Codex, Windsurf, Copilot and others) working with this repo or using it to manage a user's Cloudflare account.

## What this repo is

Agent skills (`skills/*/SKILL.md`), Cursor rules (`.cursor/rules/*.mdc`, generated from the skills) and a zero-dependency Node CLI (`bin/cf-skills.mjs`, commands in `scripts/`) that calls the official Cloudflare API v4.

| Task | Skill | Command |
|---|---|---|
| Is this domain secure? What do I fix first? | `skills/cloudflare-zone-audit` | `cf-skills audit` |
| Point a domain/subdomain at a host, edit DNS | `skills/cloudflare-dns-records` | `cf-skills dns ...` |
| Block attacks, protect admin, block countries | `skills/cloudflare-waf-rules` | `cf-skills waf ...` |
| Stop brute force / API abuse | `skills/cloudflare-rate-limiting` | `cf-skills ratelimit ...` |
| Stop form spam and bot signups | `skills/cloudflare-turnstile` | `cf-skills turnstile ...` |
| Which domains do I have, which nameservers | `skills/cloudflare-zones-overview` | `cf-skills zones ...` |

`cf-skills` = `node bin/cf-skills.mjs` in a clone, or `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills`.

## Non-negotiable safety rules

1. The token comes only from `CLOUDFLARE_API_TOKEN` (env or git-ignored `.env`). Never ask the user to paste it in chat, never print it, never commit it. There is deliberately no `--token` flag.
2. Writes are dry runs until `--apply`. Show the printed plan to the user, wait for an explicit "yes", then re-run the same command with `--apply --yes`.
3. Never delete records or rules the user did not name. Never widen token permissions beyond `docs/TOKEN-PERMISSIONS.md`.
4. Run `cf-skills audit` before and after, and report the score change in plain English.
5. Zone settings (SSL mode, Always Use HTTPS, TLS, Bot Fight Mode, DNSSEC) are reported by the audit but not changed by these scripts; walk the user through the dashboard.

## Working on the code

- Node 18.17+, no dependencies. `npm test` runs the suite against a local mock Cloudflare API (`test/mock-cloudflare.mjs`); it never contacts Cloudflare.
- After editing a skill, run `node scripts/build-cursor-rules.mjs` to regenerate the Cursor rules.
- Never add real zone IDs, account IDs, tokens or domains to fixtures. Use `.example` domains and documentation IPs (203.0.113.0/24, 198.51.100.0/24).
