# Safety model

1. **Scoped token, from the environment only.** `CLOUDFLARE_API_TOKEN` is read from the environment or a git-ignored `.env`. There is no `--token` flag (passing one is rejected), so tokens do not end up in shell history or agent transcripts. Error messages are redacted before printing.
2. **Dry run by default.** Every write (`dns add/subdomain/update/delete`, `waf add/delete`, `ratelimit add/delete`, `turnstile create`) prints the exact HTTP method, URL, JSON body, a before/after diff where relevant, and the equivalent `curl` (with `$CLOUDFLARE_API_TOKEN`, never the value). Nothing is sent.
3. **Two keys to apply.** `--apply` alone asks you to type `yes` in an interactive terminal. In a non-interactive shell (CI, AI agents) it refuses unless `--yes` is also given. Agents are instructed to add `--yes` only after the human approved the plan in chat.
4. **Idempotent and narrow.** Adding a record or rule that already exists is a no-op. Deletes need an exact record (`--id`, or `--name` + `--type` matching one record) or rule id. Rules are appended, never reordering or replacing existing ones.
5. **Read-only audit.** `audit` only sends GET requests (tested).
6. **Secrets stay server-side.** `turnstile create` never prints the widget secret; `--secret-out` appends it to a file you choose (created with 0600 permissions) and warns if that file is not git-ignored.
7. **Tested offline.** `npm test` runs every command against a local mock of the Cloudflare API with fake `.example` data.
