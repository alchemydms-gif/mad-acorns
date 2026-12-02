# Mad Acorns

Next.js app for private family workspaces, with OpenRouter for model calls. It runs on Node.js 20.

There is no `docs/` plan in this repository yet. The local stack is Next.js, Supabase's native runtime (no Docker), and OpenRouter.

## Develop

```bash
npm ci
npx supabase start --runtime native --eager
npm run dev
```

The dev server listens on port 3000. The local API port is chosen when the stack starts. `supabase status --env` prints the API URL and keys as JSON. Put `API_URL` in `NEXT_PUBLIC_SUPABASE_URL` and `ANON_KEY` in `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`. See `.env.example`.

Set `OPENROUTER_API_KEY` to send a prompt. The model list works without that key.

## Checks

```bash
npm test
npm run test:rls
npm run lint
npm run typecheck
npm run build
```

`npm test` runs the Vitest unit tests. `npm run test:rls` needs the local stack from `npx supabase start --runtime native --eager`. It reads `API_URL`, `ANON_KEY`, and `SERVICE_ROLE_KEY` from `supabase status --env` (or the names in `.env.example`) and refuses any host other than localhost.

`npm run typecheck` runs `next typegen` before `tsc`. Next.js writes route helpers such as `LayoutProps` into gitignored files, so a clean checkout does not have them until that step runs.

GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, and build on every pull request to `main` and every push to `main`. A second job starts local Supabase with the native runtime and runs `npm run test:rls`. The same workflow scans the git history with gitleaks and fails if it finds a secret.
