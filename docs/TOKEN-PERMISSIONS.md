# Minimal Cloudflare API token permissions

Create tokens at **Cloudflare dashboard > My Profile > API Tokens > Create Token > Create Custom Token**.
Use the smallest token for the job, limit it to the one zone (and account) you need, and set an expiry.
Permission names below are as shown in the dashboard; the API docs sometimes call "Edit" "Write".

## 1. Read-only audit token (start here)

Used by `audit`, `zones`, `dns list`, `waf list`, `ratelimit list`, `verify-token`.

| Type | Permission | Access | Needed for |
|---|---|---|---|
| Zone | Zone | Read | find the zone, `zones list/show` |
| Zone | Zone Settings | Read | SSL mode, Always Use HTTPS, minimum TLS |
| Zone | DNS | Read | DNS records, DNSSEC status |
| Zone | Zone WAF | Read | WAF custom rules + rate limiting rules |
| Zone | Bot Management | Read | Bot Fight Mode status |

Zone Resources: **Include > Specific zone > your domain**. Any missing read permission just shows as `[SKIP]` in the audit.

## 2. Change token (only when you are about to make changes)

Add only what the task needs, on top of the read-only set:

| Task | Type | Permission | Access |
|---|---|---|---|
| `dns add / subdomain / update / delete` | Zone | DNS | Edit |
| `waf add / delete`, `ratelimit add / delete` | Zone | Zone WAF | Edit |
| `turnstile list` | Account | Turnstile | Read |
| `turnstile create` | Account | Turnstile | Edit |

Account Resources (Turnstile only): **Include > your account**.

## Do not grant

- Account-wide "all zones" access when one zone is enough.
- Zone Settings Edit, SSL and Certificates Edit, Account Settings Edit, Workers, Billing, Members or API Tokens permissions. These scripts never need them.
- The Global API Key. These scripts only accept scoped API tokens, sent as `Authorization: Bearer`.

## Store it safely

```bash
cp .env.example .env        # .env is git-ignored
# edit .env: CLOUDFLARE_API_TOKEN=...
node bin/cf-skills.mjs verify-token
```

- Never paste the token into an AI chat, an issue, or a screenshot. Agents read it from the environment.
- Set an expiry and IP filtering if you can. Roll (revoke and re-create) the token if it was ever exposed.
- In CI, store it as an encrypted secret (for example a GitHub Actions secret) and use the read-only token for scheduled audits.

Reference: Cloudflare docs, [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/) and [Create API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).
