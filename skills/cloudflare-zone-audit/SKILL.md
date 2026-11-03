---
name: cloudflare-zone-audit
description: Read-only security posture audit of a Cloudflare zone (SSL mode, HTTPS, TLS, WAF, rate limiting, bots, DNSSEC, exposed origin IPs, dangling CNAMEs) with plain-English findings and a score out of 100. Use when the user asks if their Cloudflare setup or domain is secure, launch-ready, or what to fix first.
---

# Cloudflare zone audit

Run commands with `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills <command>` or, inside a clone of the repo, `node bin/cf-skills.mjs <command>`. Below, `cf-skills` means either. Zone is `--zone <domain or zone id>` or `$CLOUDFLARE_ZONE_ID`.

## When to use

The user wants to know how well their domain is protected, or before/after any Cloudflare change.

## Steps

1. Confirm `CLOUDFLARE_API_TOKEN` is set (`cf-skills verify-token`). If not, point the user to `docs/TOKEN-PERMISSIONS.md` (read-only audit token).
2. Run `cf-skills audit --zone <domain>`. It only makes GET requests.
3. Summarise for a non-technical founder: score, then each FAIL in one sentence (what it means for their customers), then the fix.
4. Offer the matching fix commands as dry runs (they change nothing):
   - WAF missing: `cf-skills waf add --template block-sensitive-files`
   - Rate limiting missing: `cf-skills ratelimit add --template protect-login`
   - Origin IP exposed: `cf-skills dns update --name <n> --type A --proxied true` (check it is a web record, not mail)
   - Dangling CNAME: `cf-skills dns delete --name <n> --type CNAME` (only after the user confirms it is unused)
   - SSL / HTTPS / TLS / Bot Fight Mode / DNSSEC: explain the dashboard toggle; these scripts do not change zone settings.
5. For CI, `cf-skills audit --fail-under 70` exits with code 3 when the score is lower.

A SKIP line means the token lacks a read permission; that check is left out of the score.

## Safety rules (always)

- The API token lives only in the environment (`CLOUDFLARE_API_TOKEN`) or a git-ignored `.env`. Never ask the user to paste it into chat, never print it, never pass it as a flag, never commit it.
- Every write command is a **dry run** by default. Run it without `--apply` first, show the user the printed plan, and wait for an explicit "yes" in chat.
- Only after that "yes", re-run the **same** command with `--apply --yes` (your shell is not interactive). Never add `--yes` on your own initiative.
- Never delete records or rules the user did not name. Never widen the token's permissions.
- Run `cf-skills audit` before and after changes and tell the user what moved.
