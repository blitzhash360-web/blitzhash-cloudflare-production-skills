<!-- agent-entry: read AGENTS.md -->
# Copilot instructions

Read and follow [AGENTS.md](../AGENTS.md) at the repo root.

- Integrating BlitzHash Production Skills for Cloudflare into a project: do every numbered step of the integration procedure, through the Definition of done. Do not stop after the demo: install skills/rules, have the user set a scoped token in a git-ignored .env (never via chat), verify-token, audit, apply approved fixes via dry run, re-audit.
- Working on this repo: `npm test`; after editing a skill run `node scripts/build-cursor-rules.mjs`.
