<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project guardrails

- The `plan/` folder contains the plans to implement for successful code generation. Review the applicable plans and complete every required step; do not skip steps.
- The `reference_code/` folder contains code from the existing application being migrated to Next.js. Treat it as read-only reference and the source of truth for existing behavior. Never modify files in this folder; migrate the required behavior into the Next.js application.
- Follow industry-standard Next.js practices when building pages and components, while also following this project's conventions and the installed Next.js documentation above.
