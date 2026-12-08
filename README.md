# Mad Acorns

Next.js app for private family workspaces, with OpenRouter for model calls. It runs on Node.js 24 (Vercel stopped building Node 20 projects on October 1, 2026).

The product requirements and build order are in [docs/requirements.md](docs/requirements.md) and [docs/build-plan.md](docs/build-plan.md). The local stack is Next.js, Supabase's native runtime (no Docker), and OpenRouter. Public sign-up is off (`auth.enable_signup` in `supabase/config.jsonc`, this CLI's config file).

## Develop

```bash
npm ci
npx supabase start --runtime native --eager
npm run dev
```

The dev server listens on port 3000. The local API port is chosen when the stack starts. `supabase status --env` prints the API URL and keys as JSON. Put `API_URL` in `NEXT_PUBLIC_SUPABASE_URL` and `ANON_KEY` in `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`. See `.env.example`.

Leave `NEXT_PUBLIC_SITE_URL` empty on this machine. Sign-in then sends magic links back to the local address the browser opened, `localhost:3000` or `127.0.0.1:3000`. On Vercel, set it to the site's `https://` address and redeploy. `http://` is accepted only for localhost, and a missing or invalid address in production shows the existing "couldn't send a sign-in link" message. Steps for the real project are in [Inviting family](docs/family-invites.md).

Model calls go through `src/lib/ai/gateway.ts`. It reads the model from `model_configs`, reserves the workspace monthly cap, calls OpenRouter, and logs the cost. That reservation is one database step: it locks the workspace, counts this month's settled spend plus open holds, and refuses when the cap would be passed. The hold is settled to the real cost after a charge, or released when the call does not charge. A hold older than 15 minutes no longer counts. Set `OPENROUTER_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` for the dev server. Neither name is prefixed with `NEXT_PUBLIC_`.

## First app admin

Only an app admin can create a workspace, change a monthly spend cap, or edit `model_configs`. Family members cannot. Signed-in users can read the model table. Text and image rows name a specific OpenRouter model. Text rows, and image draft, sit 25 percent above the published price, so one call stays bounded. Each row also has `max_output_tokens` (sent as `max_tokens` on chat calls) and prices: USD per million prompt tokens, USD per million completion tokens, and USD per image. Chat rows send those as OpenRouter `provider.max_price` (`prompt`, `completion`, and `image` for images). The gateway refuses before the call when the worst case from the prompt length and those limits would exceed `max_cost_usd`. An image row can set `request_api` to `images` and use OpenRouter's Image API instead. That API has no `max_price` switch. The gateway asks for one image and refuses before the call when the row's per-image ceiling would exceed `max_cost_usd` or the money left this month. Image draft is FLUX 3.1 (`black-forest-labs/flux-3-1-image`) at resolution `1K` and quality `low`. Image standard is MAI-Image 2.7 (`microsoft/mai-image-2.7`): aspect ratio `1:1`, no resolution and no quality, ceiling $0.07 per image. Image best is GPT Image 2.6 Sunburst (`openai/gpt-image-2.6-sunburst`): quality `high` and no resolution, ceiling $0.15 per image. Dave set those ceilings on 2026-12-04 above a simple prompt ($0.0349 for standard, $0.0412 for best) so a complex image still fits. The try-a-generation form lives on the Admin page, which only an app admin can open. It shows each returned picture on the page. `POST /api/generate` refuses anyone who is not an app admin. The monthly cap check is unchanged. GPT Image sends quality `high` and refuses every other quality, including a missing one, before the request. A charge above the ceiling is still logged, with a warning. Video is not sent: the video API has no `max_price`. Audio is not sent: `max_price` has no audio field. The generation log is written by the server (the service role), not by a signed-in user. Nobody can insert into `app_admins` from the app. The first admin is recorded locally, and the key stays on this machine:

```bash
npx supabase status --env --output-format text > /tmp/sb.env
set -a && source /tmp/sb.env && set +a
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
export NEXT_PUBLIC_SUPABASE_URL="$API_URL"
node scripts/bootstrap-admin.mjs you@example.com "Your workspace"
rm -f /tmp/sb.env
```

The script refuses any host other than localhost. It creates that email with no password, adds `app_admins`, and creates their workspace. Run it again and it reuses the same person. To mark an account that already exists, without putting a key in the command:

```bash
npx supabase db query "insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;"
```

That talks to the local database as a superuser. Do not point it at a hosted project.

## Inviting someone

Sign-up is off, so a magic link only works for an email already on the invite list. The invite script is the way to add someone until the invite screens exist. It refuses any host other than localhost. A new name gives that person their own workspace. `--join` adds them to a workspace that already exists.

```bash
node scripts/invite.mjs sister@example.com --workspace "Sister"
node scripts/invite.mjs cousin@example.com --join <workspace-id> --role member
```

Use the same environment variables as the admin script. The person then opens the app, enters that email, and follows the link in the local mail inbox (no email is sent to a real provider). The inbox is part of `npx supabase start`.

Taking an invite back uses the same local variables. It removes the invite and, when they already joined, their membership in that workspace. The sign-in account is deleted only when they belong to no other workspace. Spend stays. It refuses to remove the last owner. Run it again and it reports that the invite is already gone.

```bash
node scripts/revoke-invite.mjs sister@example.com
```

Those scripts, and `npx supabase db query`, cannot be pointed at the hosted project. The dashboard steps for the real Supabase project, including taking an invite back at https://www.madacorns.com, are in [docs/family-invites.md](docs/family-invites.md).

## One logged test call

This is the check that the gateway bills a real model and writes a row. Run it on your machine with your own dev key. CI never calls OpenRouter, and this repo does not contain a key.

1. Start the local stack and the app: `npx supabase start --runtime native --eager`, then `npm run dev`.
2. In `.env.local`, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from `npx supabase status --env` (`API_URL` and `ANON_KEY`). Set `SUPABASE_SERVICE_ROLE_KEY` to that stack's `SERVICE_ROLE_KEY`. Set `OPENROUTER_API_KEY` to your dev key. Restart `npm run dev` after saving. Do not commit the file.
3. Create the app admin if you have not (see above). A new workspace starts at a $0 cap, and the gateway refuses every call until that changes. This query talks to the local database only. Do not point it at a hosted project.

```bash
npx supabase db query "update public.workspaces set monthly_spend_cap_usd = 5 where name = 'Home';"
```

Use the workspace name you gave the admin script. The text/draft per-call ceiling is $0.001140, so a cap of $5 covers a short call.

4. Open http://127.0.0.1:3000 and sign in with the magic link from the local inbox (see [Inviting someone](#inviting-someone)). You land on What's on your mind? for that workspace. That screen saves a note, photos, and links. It does not call a model. The app admin then opens Admin in the top bar. That page has the try-a-generation form. A family member does not see Admin, and opening `/admin` says not allowed.
5. A real logged call is `POST /api/generate` from the app admin, once the cap is above $0. Anyone else is refused before a model is called. The $0 refusal is covered by the gateway unit tests. When a call has been made, confirm the ledger:

```bash
npx supabase db query "select model_id, left(prompt, 80) as prompt, input_tokens, output_tokens, image_count, cost_usd from public.generations order by created_at desc limit 5;"
```

`model_id` should be the enabled `text` / `draft` row in `model_configs` (`anthropic/claude-haiku-5.5`). `cost_usd` is the usage cost OpenRouter returned for that call.

## Checks

```bash
npm test
npm run test:rls
npm run lint
npm run typecheck
npm run build
```

`npm test` runs the Vitest unit tests. `npm run test:rls` needs the local stack from `npx supabase start --runtime native --eager`. It reads `API_URL`, `ANON_KEY`, and `SERVICE_ROLE_KEY` from `supabase status --env` (or the names in `.env.example`) and refuses any host other than localhost. `npm run test:e2e` signs in through the local mail inbox. It needs the same stack, plus `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

`npm run typecheck` runs `next typegen` before `tsc`. Next.js writes route helpers such as `LayoutProps` into gitignored files, so a clean checkout does not have them until that step runs.

GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, and build on every pull request to `main` and every push to `main`. A second job starts local Supabase with the native runtime and runs `npm run test:rls`. The same workflow scans the git history with gitleaks and fails if it finds a secret.
