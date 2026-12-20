# Sawwi transfer package

Built {{DATE}} from commit `{{SHA}}` (branch `{{BRANCH}}`) of the Sawwi repository, by `scripts/handover/build-package.sh`.

**Start with `HANDOVER.md`.** It says what Sawwi is, where it stands, how to import this into Claude Code,
what to set up, and what is still open.

## Contents

| Path | What it is |
| --- | --- |
| `HANDOVER.md` | The handover guide (also at `source/docs/HANDOVER.md`). |
| `MANIFEST.md` | Every file in this package with its SHA-256. |
| `repo/sawwi.bundle` | The full Git history. `git clone repo/sawwi.bundle sawwi` checks out the build commit. |
| `source/` | The code and docs at the build commit, without history. |
| `db/schema.sql` | The database schema after all migrations (generated). |
| `db/README.md` | How the database works; exporting and importing production data. |
| `db/export-production-db.sh` | `pg_dump` wrapper for the owner of the production database. |
| `claude/` | `CLAUDE.md`, `AGENTS.md`, launch and settings files, project memory notes, and how to import them. |
| `env/.env.example` | Every environment variable, explained, with no values. |

No secrets and no customer data are in this package (HANDOVER.md §3 and §12).

## Ten-minute start

```bash
git clone repo/sawwi.bundle sawwi
cd sawwi
corepack enable          # pnpm 10.28.0, as pinned in package.json
pnpm install
cp .env.example .env.local
pnpm test                # 54 test files; no network, no keys
pnpm dev                 # http://localhost:3000 → "Try the live demo"
```

Then open the `sawwi` folder in Claude Code and start with the prompt in `HANDOVER.md` §4.
