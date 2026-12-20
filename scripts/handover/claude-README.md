# Claude context

What the previous Claude Code setup knew about Sawwi outside the code and docs, and how to carry it over.

| File | Where it came from | What to do with it |
| --- | --- | --- |
| `CLAUDE.md` | Repository root. Claude Code reads it automatically when the folder is open. | Keep. Edit the team-specific lines (who merges, branch names) to match your team. |
| `AGENTS.md` | Repository root, imported by `CLAUDE.md`. Written by `next dev`: it tells agents to read Next.js 16's own docs in `node_modules/next/dist/docs/` before writing code, because this Next version differs from what models were trained on. | Keep. `next dev` re-creates it if removed. |
| `launch.json` | `.claude/launch.json`: dev-server configurations the Claude desktop app's browser preview starts by name. | Keep or trim to the ports you use. |
| `settings.local.json` | `.claude/settings.local.json`: Claude Code permissions allowed in this project (only WebSearch). | Optional. |
| `memory/*.md` | Claude Code's auto-memory for this project on the previous developer's machine: five notes. | Read them once; paste what still applies into your `CLAUDE.md`, or ask Claude to save them as its memory (prompt in `HANDOVER.md` §4). |

## The five memory notes

- **sawwi-product-vision:** what Sawwi is for, the v1 scope (GCC e-commerce sellers, including direct B2B), and the cost rules (LLM never matches rows; light models; layered caching).
- **pr-process-living-docs:** every change through a PR; docs updated in every commit; only the product owner merges.
- **meaningful-branch-names:** descriptive branch names, never auto-generated ones.
- **brand-name-sawwina:** the brand was briefly renamed Sawwina and reverted; the product is Sawwi at sawwiapp.ai; the trademark question (another Saudi company trades as Sawwi) is open (D-12).
- **aramex-not-remex:** "Remex" in supplier-ordering meeting notes is a mis-hearing of Aramex.

What applied only to the previous owner (the sawwiapp.ai domain, the Hypermax Vercel team, the GitHub repository `sreejith586/sawwi`) can be dropped.
