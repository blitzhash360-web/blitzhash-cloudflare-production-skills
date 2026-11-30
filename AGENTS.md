# AGENTS.md — BlitzHash Production Skills for Cloudflare

Instructions for AI coding agents (Claude Code, Cursor, Codex, Windsurf, Copilot and others).

**Which case are you in?**

- **You were given this repo's link and asked to set it up for a project / harden a Cloudflare domain** → follow [Set up the Cloudflare skills for a project](#set-up-the-cloudflare-skills-for-a-project), every step, in order.
- **The skills are already installed and the user asked for a Cloudflare change** → use the task table under [What this repo is](#what-this-repo-is) and obey the [Non-negotiable safety rules](#non-negotiable-safety-rules).
- **You are working on this repo's own code** → see [Working on the code](#working-on-the-code).

---

## Set up the Cloudflare skills for a project

**Do not stop after the demo or after copying files.** The job is done when the skills/rules are installed for the project's AI tools, a scoped token is configured by the user without ever passing through chat, the token is verified, the domain has a baseline audit explained in plain English, and any fix the user approved has been applied through a dry run and re-audited. Finish every step and the [Definition of done](#definition-of-done).

Requirements: Node 18.17+, git. Zero dependencies. A Cloudflare account with the domain (zone) on it.

### Step 0 — Ground rules (no regressions)

1. In the project, `git status` clean or a new branch (`git checkout -b add-cloudflare-skills`).
2. Files added to the project: skill folders, `cloudflare-*.mdc` Cursor rules, and (if missing) a `.env` entry **created by the user**. App code is not touched.
3. **The token never passes through you.** Do not ask the user to paste it, do not print it, do not pass it as a flag (there is deliberately no `--token`). It lives only in the environment or a git-ignored `.env`.
4. Every Cloudflare write is a dry run first; show the plan; wait for an explicit "yes"; then re-run with `--apply --yes`. Never delete records/rules the user did not name.

### Step 1 — Detect

```bash
git status
ls -d .claude .cursor .agents AGENTS.md CLAUDE.md 2>/dev/null     # agent tools in use
git check-ignore -q .env && echo ".env is ignored" || echo ".env NOT ignored"
grep -rhoE "https?://[a-z0-9.-]+\.[a-z]{2,}" README.md package.json wrangler.toml 2>/dev/null | sort -u | head   # the domain
```

If `.env` is not ignored, add it to `.gitignore` before anything else.

### Step 2 — Try it with fake data (no token)

```bash
npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills demo
```

Expected: an audit and dry runs against a local mock; nothing contacts Cloudflare.

### Step 3 — Install skills and rules into the project

```bash
git clone --depth 1 https://github.com/blitzhash360-web/blitzhash-cloudflare-production-skills /tmp/bh-cf-skills
# Claude Code / Agent Skills tools (pick the folders for the tools in use)
mkdir -p .claude/skills .agents/skills
cp -R /tmp/bh-cf-skills/skills/cloudflare-* .claude/skills/
cp -R /tmp/bh-cf-skills/skills/cloudflare-* .agents/skills/
# Cursor: only the cloudflare-*.mdc rules (not this repo's own pointer file)
mkdir -p .cursor/rules && cp -n /tmp/bh-cf-skills/.cursor/rules/cloudflare-*.mdc .cursor/rules/
rm -rf /tmp/bh-cf-skills
```

Use `cp -n` (no overwrite) for any folder that already holds files with the same names, and tell the user about skipped files. In the skills, `cf-skills` means `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills`.

### Step 4 — Token (the user does this)

Tell the user exactly this, and wait until they confirm it is done:

1. Cloudflare dashboard → My Profile → API Tokens → Create Token → Create Custom Token.
2. Permissions for the **read-only audit token**: Zone/Zone Read, Zone/Zone Settings Read, Zone/DNS Read, Zone/Zone WAF Read, Zone/Bot Management Read. Zone Resources: Include → Specific zone → their domain. Set an expiry. (Full list: [docs/TOKEN-PERMISSIONS.md](docs/TOKEN-PERMISSIONS.md).)
3. Put it in the project's git-ignored `.env` as `CLOUDFLARE_API_TOKEN=...` (or export it in their shell). Optional: `CLOUDFLARE_ZONE_ID=`, `CLOUDFLARE_ACCOUNT_ID=`.

Changes later need a separate token with only the extra Edit permission for that task (DNS Edit, Zone WAF Edit, Turnstile Edit).

### Step 5 — Verify the token and audit

```bash
npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills verify-token               # expect: valid and active (no secret printed)
npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills audit --zone THEIR-DOMAIN.example
```

Run from the project folder so `.env` is read. Expected: a score out of 100 with PASS/FAIL/SKIP per check (SKIP = missing read permission). Explain the worst items in plain English.

### Step 6 — Fix (only with an explicit yes per change)

For each fix the user wants (e.g. `waf add --template block-sensitive-files`, `ratelimit add …`, DNS changes, Turnstile): run the command **without** `--apply`, show the printed plan, wait for "yes", then re-run with `--apply --yes`. Zone settings (SSL mode, Always Use HTTPS, TLS, Bot Fight Mode, DNSSEC) are not changed by the scripts: walk the user through the dashboard. For Turnstile, put the secret only in server-side env (`--secret-out .env.local`), never in `NEXT_PUBLIC_`/`VITE_`.

### Step 7 — Re-audit and verify

```bash
npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills audit --zone THEIR-DOMAIN.example   # score should be equal or higher
git status --short     # only skill/rule files (and .gitignore); .env must NOT appear
```

If the project has build/test scripts, run them once: unchanged.

### Step 8 — Report

Score before/after, each change applied (with what it does), what the user should do in the dashboard, and a reminder to delete or expire change tokens after use.

### Definition of done

- [ ] Skills and `cloudflare-*.mdc` rules installed for the project's agent tools; nothing overwritten
- [ ] Token created by the user, stored only in env/git-ignored `.env`; `verify-token` passes; token never in chat, logs or git
- [ ] Baseline audit explained; approved fixes applied via dry run → yes → `--apply --yes`; re-audit done
- [ ] User told score change, remaining dashboard steps, and token hygiene

### Troubleshooting

| Symptom | Fix |
|---|---|
| `verify-token` fails | Token missing from env/`.env` in the current folder, expired, or wrong; the user re-creates it. |
| Many `[SKIP]` in audit | The token lacks a read permission from Step 4. |
| A write returns a permissions error | Needs the change-token permission for that task (docs/TOKEN-PERMISSIONS.md). |

### Rollback

Each `add` has a matching `delete` (dry run first). Remove installed skill/rule files to uninstall. Tell the user to revoke tokens they no longer need.

---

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
