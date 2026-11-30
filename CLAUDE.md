<!-- agent-entry: read AGENTS.md -->
# CLAUDE.md

Read and follow [AGENTS.md](AGENTS.md). It holds the full procedure.

- Asked to add or set up BlitzHash Production Skills for Cloudflare in a project from this repo's link? Follow the **integration procedure** in AGENTS.md, every step through the Definition of done. Do not stop after the demo: install skills/rules, have the user set a scoped token in a git-ignored .env (never via chat), verify-token, audit, apply approved fixes via dry run, re-audit.
- Working on this repo itself? See **"Working on this repo"** in AGENTS.md: `npm test`; after editing a skill run `node scripts/build-cursor-rules.mjs`.

---

Read and follow [AGENTS.md](AGENTS.md). Skills live in `skills/` (copy them to `~/.claude/skills/` or `.claude/skills/` to use them in other projects).
