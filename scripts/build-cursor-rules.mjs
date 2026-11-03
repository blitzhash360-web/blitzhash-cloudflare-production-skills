// Regenerates .cursor/rules/*.mdc from skills/*/SKILL.md so both stay in sync.
// Usage: node scripts/build-cursor-rules.mjs
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(`${root}.cursor/rules`, { recursive: true });
for (const name of readdirSync(`${root}skills`)) {
  const md = readFileSync(`${root}skills/${name}/SKILL.md`, 'utf8');
  const m = md.match(/^---\nname: (.+)\ndescription: (.+)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`bad frontmatter in ${name}`);
  const body = `<!-- Generated from skills/${name}/SKILL.md by scripts/build-cursor-rules.mjs. Edit the skill, not this file. -->\n${m[3]}`;
  writeFileSync(`${root}.cursor/rules/${name}.mdc`, `---\ndescription: ${m[2]}\nalwaysApply: false\n---\n${body}`);
}
writeFileSync(
  `${root}.cursor/rules/cloudflare-safety.mdc`,
  `---
description: Safety rules for any Cloudflare change made by the agent (tokens, dry run, confirmation)
alwaysApply: true
---
# Cloudflare change safety

- Read the Cloudflare API token only from \`CLOUDFLARE_API_TOKEN\` (env or git-ignored .env). Never ask for it in chat, print it, pass it as a flag, or commit it.
- Use the scripts in this repo (\`node bin/cf-skills.mjs ...\`) instead of hand-written curl calls, so every change is planned and logged.
- Every write runs as a dry run first. Show the plan, wait for the user's explicit "yes", then re-run the same command with \`--apply --yes\`.
- Never delete DNS records or rules the user did not name. Never request a token with more permissions than docs/TOKEN-PERMISSIONS.md lists.
- Run \`node bin/cf-skills.mjs audit\` before and after changes and report the score change.
`
);
console.log('cursor rules regenerated');
