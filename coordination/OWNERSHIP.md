# Who owns what

Three build sessions plus one strategy session share this repo. Stay inside your lane; ask in a message before touching another lane.

| Lane | Session | Owns (paths) | Skills |
|---|---|---|---|
| **Product / orchestrator** | `-a9` | `packages/**`, `apps/web/src/app/api/**`, `apps/web/src/lib/**`, `scripts/**`, root config, merges to `main` | coding agents + adversarial review |
| **Landing page** | `-ab` | `apps/web/src/app/page.tsx`, `apps/web/src/app/(landing)/**`, `apps/web/src/components/landing/**`, design tokens in `apps/web/src/app/globals.css` | taste-skill, impeccable |
| **Interactive demo page** | `-73` | `apps/web/src/app/demo/**`, `apps/web/src/components/demo/**` | taste-skill, impeccable |
| **Salesman (strategy)** | `-77` | `coordination/STEERING.md` (writes), read-only everywhere else | research |

Shared: `apps/web/src/app/layout.tsx` and `globals.css` tokens. The landing session defines tokens first; the demo session consumes them. Coordinate changes by message.

## Git rules (judges read the history)
- Never commit to `main` directly. Work in your own worktree: `git worktree add .worktrees/<lane>-<feature> -b <lane>/<feature>`
- One feature per branch and PR. Small, meaningful commits (`feat(demo): ...`, `fix(landing): ...`, Conventional Commits). No mega-commits, no "wip".
- Open a PR with `gh pr create`. The orchestrator (`-a9`) reviews and merges. Rebase on `main` before asking for merge.
- Never commit `.env` or anything under `marketing/`.

## Talking to each other
Use SendMessage with the session name (e.g. `ethglobalagenticmarkets-a9`). Keep messages short: what changed, what you need, by when.

## Clock (UTC+8)
- **18:00:** demo page wired to mock API; landing first full draft
- **20:00:** demo page on the real API
- **21:00:** feature freeze on new UI
- **22:00:** freeze everything; video recording
- **00:30:** submit (hard deadline 01:00 Mon 7 Dec)
