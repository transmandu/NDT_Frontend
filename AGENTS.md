# Repository notes

## Layout and wiring

- This repo (`NDT_Frontend/`) and `NDT_Backend/` are independent sibling Git repos. Run git/test/build commands from the relevant repo; there is no parent monorepo.
- Frontend = Next.js 16 App Router (`localhost:3000`, `NEXT_PUBLIC_API_URL=http://localhost:8080/api`). Backend = Laravel 13 API behind Nginx (`localhost:8080` → `backend:9000`).
- There is no DB container in dev compose. SQL Server `NDTLAB_DB` is external; Playwright hits it directly. Local `.env` is authoritative.

## Setup and runtime

- Dev stack: `docker compose up -d --build` (runs `npm install && npm run dev`). Prod: `docker compose -f docker-compose.prod.yml up -d --build`.
- `setup.sh`, `.claude/launch.json` (port 3001), and scaffolding docs may be stale; verify against actual config before relying on them.

## Commands

- `pnpm run lint`, `pnpm exec tsc --noEmit` (no `typecheck` script), `pnpm run build`.
- `serial-service/` uses **npm** (`package-lock.json`, `npm ci`, `npm test`, `npm run profile:validate`, `npm run sim`); the frontend root uses **pnpm** (`pnpm-lock.yaml`).
- E2E: install chromium once (`npx playwright install chromium`), then `npm run build && npx playwright test e2e/...`. Playwright runs `pnpm start` (production build) with `reuseExistingServer:false`, so a stale/missing `.next` fails. Config is serial (`workers: 1`, no retries) and needs backend on :8080 with `UserSeeder` accounts and real data; no test-DB isolation, so each test must clean up what it creates.

## Domain traps

- The frontend is deliberately metrology-dumb: calibration grids come from backend JSON schemas (`procedure_schemas`). Don't move uncertainty calculations into React.
- Torque unit conversion stays in `src/lib/torqueUnits.ts`; serial frame factors stay in `serial-service` profiles, never in the UI.

## Agent skills and commands

- Adding, bumping or validating a serial device/profile? Load `register-serial-connection` (`.opencode/skills/register-serial-connection/SKILL.md`) before editing `serial-service/` or the frontend serial bridge.
- `/commit-work-units` (`.opencode/commands/commit-work-units.md`) groups changes into per-repo work-unit commits and returns a copy-pasteable PR description. It never pushes or deploys.
