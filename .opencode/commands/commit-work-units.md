---
description: Create work-unit commits across NDT repos and return copy-pasteable PR descriptions
---

Group current working-tree changes into reviewable work-unit commits, then return a copy-pasteable change description per repository. Scope: $ARGUMENTS (empty = both repos; if a repo name is given, restrict to it).

## Workspace layout

- `NDT_Frontend/` and `NDT_Backend/` are independent Git repositories side by side. Never run Git commands in their parent container folder and never use `git add -A` there.
- Resolve repos relative to this command's repo: the command lives in `NDT_Frontend/.opencode/commands/`; the sibling is `../NDT_Backend` when present. If a named sibling is missing, report it and continue with the repo that exists.

## Hard rules

- Local commits only. Never push, pull, rebase, merge, deploy (`deploy-windows.ps1`), run migrations/seeders, or open PRs.
- Stop and report (do not commit) if a repo is mid rebase/merge (`.git/rebase-merge`, `.git/rebase-apply`, `.git/MERGE_HEAD`) or has unmerged paths (`UU`/`AA`).
- Stage explicit file paths per commit (`git add -- <paths>`). Never `git add -A`.
- Conventional Commits: `<type>(<scope>): <outcome>` and a body that explains the outcome/tradeoff. No `Co-Authored-By` and no AI attribution.
- Commit by work unit (one deliverable behavior/fix/migration/docs unit), not by file type. Keep tests with the behavior they verify and docs with the user-visible change they explain. Each commit should leave the repo coherent and be a reasonable rollback/PR slice.
- Do not shrink diffs by deleting comments, docs, tests, or blank lines to fit a size budget; slice by work unit instead.
- Files outside both repos (e.g. a container-root `AGENTS.md`) are local-only notes: never commit them.

## Workflow

1. For each repo in scope, inspect: `git status --short --branch`, `git diff --stat`, `git diff --name-only --diff-filter=U`, `git log --oneline -5`. Confirm it is not mid rebase/merge.
2. Partition changes into independent work units ordered by dependency so each commit stands alone (typical order: schema/catalog -> engine/core -> wiring/config -> UI -> tooling -> docs/skill). Keep related tests/docs in the same unit.
3. Verify before committing: reuse focused results already run in this session when the tree is unchanged; otherwise run the smallest relevant commands for the affected package (`serial-service`: `npm test`/`npm run lint`/`npm run build` as needed; `NDT_Frontend`: `pnpm test`, `pnpm run lint`, `pnpm exec tsc --noEmit` as needed; `NDT_Backend`: `php artisan test --filter=<target>`). Do not block on known unrelated baseline failures; report them as pre-existing.
4. For each unit: `git add -- <explicit paths>` then `git commit` with the Conventional Commit message.
5. Confirm each repo is clean (`git status --short`) and collect the created hashes (`git log --oneline -n <count>`).

## Output contract

Reply in the user's language as plain copy-pasteable lists (no tables), one section per repo:

- `Commits`: one line per commit as `<hash> <subject>`.
- Brief summary of the repo change.
- `Archivos creados`: one bullet per file as `path — what was done`.
- `Archivos modificados`: one bullet per file as `path — what was done`.
- `Verificación`: commands run with exact results (or `N/A` with reason).
- `Pendiente humano`: push / PR / Windows deploy / migrations-seeders as applicable.
- `Nota local` (only if needed): changed files outside the repos that were not committed.
