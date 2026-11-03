---
name: cloudflare-waf-rules
description: Create, list and delete Cloudflare WAF custom rules from safe templates (block .env/.git probes, block WordPress probes, challenge the admin area, challenge countries) or a custom Rules-language expression, with dry-run and confirmation. Use when the user asks to block bots, attacks, countries or paths, or protect an admin page.
---

# Cloudflare WAF custom rules

Run commands with `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills <command>` or, inside a clone of the repo, `node bin/cf-skills.mjs <command>`. Below, `cf-skills` means either. Zone is `--zone <domain or zone id>` or `$CLOUDFLARE_ZONE_ID`.

## Commands

- See templates: `cf-skills waf templates`
- List rules: `cf-skills waf list`
- Add from template: `cf-skills waf add --template block-sensitive-files`
- Admin area: `cf-skills waf add --template challenge-admin --path /admin`
- Countries you do not serve: `cf-skills waf add --template challenge-countries --countries XX,YY`
- Custom: `cf-skills waf add --expression "(http.request.uri.path contains \"/internal\")" --action block --description "Block /internal"`
- Delete: `cf-skills waf delete --rule-id <id from list>`

## Guidance

- Prefer `managed_challenge` over `block` when real users could match (admin pages, countries). Use `block` for paths no human should request (`/.env`, `/.git/`).
- Do not add `block-wordpress-probes` to a WordPress site.
- Rules are appended to the `http_request_firewall_custom` phase entry point ruleset (created on first use). A rule with the same description is never duplicated.
- Free plan: 5 custom rules and no regex `matches` operator. After adding, ask the user to watch Security > Events for false positives for a few days.
- Token: Zone Read + Zone WAF Edit.

## Safety rules (always)

- The API token lives only in the environment (`CLOUDFLARE_API_TOKEN`) or a git-ignored `.env`. Never ask the user to paste it into chat, never print it, never pass it as a flag, never commit it.
- Every write command is a **dry run** by default. Run it without `--apply` first, show the user the printed plan, and wait for an explicit "yes" in chat.
- Only after that "yes", re-run the **same** command with `--apply --yes` (your shell is not interactive). Never add `--yes` on your own initiative.
- Never delete records or rules the user did not name. Never widen the token's permissions.
- Run `cf-skills audit` before and after changes and tell the user what moved.
