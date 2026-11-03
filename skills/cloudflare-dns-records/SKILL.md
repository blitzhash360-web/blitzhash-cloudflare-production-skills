---
name: cloudflare-dns-records
description: List, add, update and delete Cloudflare DNS records and subdomains (A, AAAA, CNAME, TXT, MX, CAA) with dry-run plans and explicit confirmation. Use when the user wants to point a domain or subdomain at a host (Vercel, Netlify, Lovable, a VPS), fix a record, or toggle the orange-cloud proxy.
---

# Cloudflare DNS records and subdomains

Run commands with `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills <command>` or, inside a clone of the repo, `node bin/cf-skills.mjs <command>`. Below, `cf-skills` means either. Zone is `--zone <domain or zone id>` or `$CLOUDFLARE_ZONE_ID`.

## Commands

- List: `cf-skills dns list [--type CNAME]`
- New subdomain (type picked from the target): `cf-skills dns subdomain --name app --target cname.vercel-dns.com --proxied false`
- Add any record: `cf-skills dns add --type TXT --name @ --content "v=spf1 include:_spf.example.com ~all"`
- Update (shows a before -> after diff): `cf-skills dns update --name staging --type A --proxied true`
- Delete: `cf-skills dns delete --name old-landing --type CNAME`

## Guidance

- Web records (A/AAAA/CNAME for the site) should normally be proxied (orange cloud) so the server IP stays hidden. Mail records must stay DNS-only.
- Many app hosts (Vercel, Netlify and similar) ask for DNS-only CNAMEs or extra SSL settings when proxied; follow the host's custom-domain guide and say so.
- A CNAME cannot share a name with other records; the script refuses and explains.
- Adding a record that already exists is a no-op, so re-running is safe.
- Token: Zone Read + DNS Edit, limited to the one zone.

## Safety rules (always)

- The API token lives only in the environment (`CLOUDFLARE_API_TOKEN`) or a git-ignored `.env`. Never ask the user to paste it into chat, never print it, never pass it as a flag, never commit it.
- Every write command is a **dry run** by default. Run it without `--apply` first, show the user the printed plan, and wait for an explicit "yes" in chat.
- Only after that "yes", re-run the **same** command with `--apply --yes` (your shell is not interactive). Never add `--yes` on your own initiative.
- Never delete records or rules the user did not name. Never widen the token's permissions.
- Run `cf-skills audit` before and after changes and tell the user what moved.
