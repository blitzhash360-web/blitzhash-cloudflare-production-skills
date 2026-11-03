---
name: cloudflare-zones-overview
description: Show which domains (zones) a Cloudflare account has, their status, plan, nameservers and DNS record summary, read-only. Use when the user asks what domains they have on Cloudflare, whether a domain is active, or which nameservers to set at the registrar.
---

# Cloudflare domains and zones overview

Run commands with `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills <command>` or, inside a clone of the repo, `node bin/cf-skills.mjs <command>`. Below, `cf-skills` means either. Zone is `--zone <domain or zone id>` or `$CLOUDFLARE_ZONE_ID`.

## Commands

- All zones: `cf-skills zones list`
- One zone: `cf-skills zones show --zone example.com` (status, plan, nameservers, record counts)
- Token check: `cf-skills verify-token`

## Guidance

- A zone that is not `active` is not protecting the site yet; the user must set the two nameservers shown at their registrar.
- `paused` means Cloudflare is passing traffic straight to the origin with no protection.
- Registering, transferring or deleting domains is out of scope for these scripts; send the user to the dashboard for that.
- Token: Zone Read (+ DNS Read for record counts).

## Safety rules (always)

- The API token lives only in the environment (`CLOUDFLARE_API_TOKEN`) or a git-ignored `.env`. Never ask the user to paste it into chat, never print it, never pass it as a flag, never commit it.
- Every write command is a **dry run** by default. Run it without `--apply` first, show the user the printed plan, and wait for an explicit "yes" in chat.
- Only after that "yes", re-run the **same** command with `--apply --yes` (your shell is not interactive). Never add `--yes` on your own initiative.
- Never delete records or rules the user did not name. Never widen the token's permissions.
- Run `cf-skills audit` before and after changes and tell the user what moved.
