# Mad Acorns

Next.js app for local notes in Supabase, with OpenRouter for model calls. It runs on Node.js 20.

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
npm run lint
npm run typecheck
npm run build
```
