---
name: cloudflare-turnstile
description: Set up Cloudflare Turnstile (CAPTCHA alternative) end to end: create a widget, add the client widget to a form, and verify tokens server-side with siteverify (Next.js, Express, Workers). Use when the user wants to stop spam or bot signups on login, signup, contact or checkout forms.
---

# Cloudflare Turnstile setup

Run commands with `npx -y github:blitzhash360-web/blitzhash-cloudflare-production-skills <command>` or, inside a clone of the repo, `node bin/cf-skills.mjs <command>`. Below, `cf-skills` means either. Zone is `--zone <domain or zone id>` or `$CLOUDFLARE_ZONE_ID`.

## Steps

1. Create the widget (dry run first): `cf-skills turnstile create --name "Signup form" --domains example.com,www.example.com --secret-out .env.local`
   - The site key (public) is printed. The secret is masked and only written to the git-ignored file given in `--secret-out`.
2. Client: `cf-skills turnstile snippet --framework html --sitekey <sitekey>` and paste inside the form.
3. Server (required, the widget alone protects nothing): `cf-skills turnstile snippet --framework next|express|worker` and copy `snippets/turnstile/siteverify.mjs` into the project.
4. Put `TURNSTILE_SECRET_KEY` in the hosting provider env vars. Never in a `NEXT_PUBLIC_` / `VITE_` variable.
5. Test with Cloudflare's documented dummy keys first (secret `1x0000000000000000000000000000000AA` always passes, `2x0000000000000000000000000000000AA` always fails).

## Guidance

- `verifyTurnstile` fails closed (network error = not verified), rejects tokens over 2048 chars, and can check the expected hostname and action.
- Tokens are single use and expire after 300 seconds; verify once per submission.
- Token: Account > Turnstile Edit (only for `create`/`list`); `snippet` needs no token.

## Safety rules (always)

- The API token lives only in the environment (`CLOUDFLARE_API_TOKEN`) or a git-ignored `.env`. Never ask the user to paste it into chat, never print it, never pass it as a flag, never commit it.
- Every write command is a **dry run** by default. Run it without `--apply` first, show the user the printed plan, and wait for an explicit "yes" in chat.
- Only after that "yes", re-run the **same** command with `--apply --yes` (your shell is not interactive). Never add `--yes` on your own initiative.
- Never delete records or rules the user did not name. Never widen the token's permissions.
- Run `cf-skills audit` before and after changes and tell the user what moved.
