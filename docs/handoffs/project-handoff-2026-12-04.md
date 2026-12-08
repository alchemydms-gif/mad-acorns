# Project Handoff: MadAcorns (AI social post generator)
**Date:** December 4, 2026
**Status:** Phase 1 complete. Phase 2 (the idea and brief screens) is next.
**Owner:** Dave

> Note: the project's memory already carries over to new threads automatically. This document is a human-readable backup and a quick way to brief any new chat (Claude, Grok, or anyone else).

---

## 1. Project overview

MadAcorns is a private web app that helps people figure out **what** to post on social media and then produces the post. It works in this order: the user shares what's on their mind (or asks for inspiration), the AI pitches ideas, a few short questions shape the post, the app writes an editable brief, and the brief is sent to the best AI model for text and images.

It is for Dave plus separate workspaces for his adult kids. It is **not** a product for sale, and it is **not** for Sharecare or AskMD. LinkedIn is low priority.

Where things stand: the foundation (database, sign-in, spend caps, AI gateway) is built, deployed and proven. On Dec 4, 2026 Dave signed in on the live site and made the first real AI call, and its cost was logged. No user-facing screens beyond a basic test form exist yet.

## 2. Stack and how the pieces fit

| Piece | What it does | Where |
|---|---|---|
| **GitHub** | Holds the code. `main` is protected by a ruleset called "Protect main" that requires CI to pass. | `alchemydms-gif/mad-acorns` |
| **Next.js 16.5 on Node 24** | The app itself (screens and server code). Moved from Node 20 because Vercel stopped building Node 20 on Oct 1, 2026. | repo |
| **Vercel** | Hosts the live site. Rebuilds automatically when `main` changes. | https://mad-acorns.vercel.app (project name `mad-acorns`) |
| **Supabase** | Database plus magic-link sign-in. Row-level security keeps each workspace's data separate. | project ref `uypfevwqcqferohxpbsp` |
| **OpenRouter** | The single doorway to AI models (text, image, later video). Dave's existing account. | key has a $5 limit, inside an OpenRouter workspace |
| **The AI gateway** | `src/lib/ai/gateway.ts`. Every AI call goes through it: picks the model from `model_configs`, reserves the workspace's monthly cap in one locked database step (`reserve_spend`: settled spend plus open holds), calls OpenRouter, logs the cost to `generations`, then settles or releases the hold. A hold older than 15 minutes does not count. A test blocks OpenRouter use anywhere else. | repo |

**Vercel environment variables (names only, never paste the values anywhere):**
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` (set as plain config)
- `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY` (set as secrets, server only, never prefixed `NEXT_PUBLIC_`)

**Database changes are manual.** Supabase's GitHub integration was deliberately skipped. Whenever a PR adds a file under `supabase/migrations/`, Dave must run it in the Supabase SQL Editor after merging. The 7 migrations so far were applied in one go from `setup/hosted-database-setup.sql` in project files.

## 3. How the build works

- **Grok Bot "MadAcorns Build Lead"** (set up by Dave's Chief of Staff Bot) plans the work and sends tasks to **Grok Build cloud agents**, which open one pull request (PR) per task. They follow the rules in `AGENTS.md`.
- **Claude reviews** each PR Dave sends over, in plain language, with a merge recommendation.
- **Dave merges every PR himself.** Nothing merges automatically.
- Dave is new to coding and GitHub: one step at a time, plain language, no jargon without a quick explanation.

## 4. Key decisions (settled, don't reopen)

**Dec 2**
- Personal and family use only. No billing, no public sign-up.
- OpenRouter is the model layer.
- Stack: GitHub, Vercel, Supabase, OpenRouter.
- Build run by the Grok Build Lead; Dave approves each phase.

**Dec 3**
- On-screen name is **"Workspaces"** (not tenants or family).
- Structure: **Workspace > social handles > posts**. Handles are labels only (e.g. @dave.grows on Instagram). Every post is tagged to one handle.
- **No direct posting** to social platforms. Users download and post themselves.
- **Bring your own key (optional):** each workspace uses Dave's OpenRouter key with Dave's cap by default, or its own OpenRouter/OpenAI-compatible key (stored encrypted, never shown back, no Dave cap). Reason: the kids may scale up, especially video, and pay their own way.
- **Admin sees spend only**, never family members' posts.
- **Ideas come first:** "What's on your mind?" (note, photos, screenshots, links, or "inspire me") > AI pitches 5 ideas > short questions (handles, tone, post type, look, optional extras) > editable brief > draft review > history. Replaces the old 15-question set and Quick/Full modes.
- **Tone is multi-select chips per post** (Funny, Irreverent, Sarcastic, Informative, Heartfelt, Inspiring, Nostalgic, Calm, Excited, Matter-of-fact, plus custom). Optional default per handle. No sliders.
- **Handle profiles are optional and learned** from pasted examples, screenshots and approved ("kept") posts. Personal users aren't asked to describe a voice or audience.
- Users edit the **brief**, not the raw prompt (prompt is visible read-only).
- **The mocks win** over `requirements.md` and `build-plan.md` on anything about screens or flow. Dave chose not to update those two docs.
- Migrations applied by hand; Supabase GitHub integration skipped for now.

## 5. Progress to date

**Planning documents**
- Requirements: https://claude.ai/artifact/TQDur5ayGt6YZhDJef2xtG (snapshot in `docs/requirements.md`)
- Grok kickoff prompt and phased plan: https://claude.ai/artifact/JiZe1P3QUojEd825HpbUKt (snapshot in `docs/build-plan.md`)
- UI mocks, approved v3: https://claude.ai/artifact/MMGtVtUHbaicik8ryJPURM (in repo as `docs/mocks/prototype.html`; decisions in `docs/mocks/README.md`)
- Hosted setup checklist: `docs/family-invites.md`

**Phase 1 PRs (all merged; there was no #8 or #13)**

| PR | What it did |
|---|---|
| #1 | Starter app: Next.js, local Supabase, OpenRouter test routes |
| #2 | Added requirements and build plan to `docs/` |
| #3 | Standing rules for the coding agents in `AGENTS.md` |
| #4 | CI: lint, typecheck, tests, build, secret scan |
| #5 | Workspaces, members and the `generations` cost ledger, with row-level security |
| #6 | `app_admins`: only Dave creates workspaces or changes caps; only the server writes the ledger |
| #7 | Invite-only magic-link sign-in |
| #9 | `model_configs` table (12 placeholder models) |
| #10 | Configurable site address for sign-in links (`NEXT_PUBLIC_SITE_URL`) |
| #11 | The AI gateway with monthly spend caps |
| #12 | Removed the open test routes; added signed-in `POST /api/generate` |
| #14 | Per-model hard cost ceiling on each call; video and audio refused for now |
| #15 | Approved UI mocks and design decisions |
| #16 | Node 24 so Vercel can build; fixed the doc about where the service role key goes |

**Hosted setup (done Dec 3–4)**
1. Supabase project created; all tables created from the combined SQL file.
2. Public sign-ups turned off.
3. Dave made admin (`setup/make-dave-admin.sql`); his workspace cap set to $5.
4. OpenRouter key created with a $5 limit.
5. Vercel project imported from GitHub, 5 env vars set.
6. Supabase Site URL and redirect set to the Vercel address.
7. Signed in and made the first real logged call. **Phase 1 closed.**

## 6. Open items and known gaps

- **Email sender (custom SMTP) needed before inviting the kids.** Supabase's built-in email only sends to members of the Supabase project team (just Dave), about 2 per hour.
- **The Build Lead doesn't know the latest.** It hasn't been told about the Dec 3 decisions (workspaces > handles, BYOK, spend-only admin, ideas-first flow, tone chips), that the repo is on Node 24, or that the hosted Supabase and Vercel setup exists (and migrations are manual).
- **`openrouter/auto` is still the text model.** Its cost can't be fully bounded. Replace with named models per tier.
- **Unlogged-call gap:** if the ledger write fails after a successful AI call, the cost isn't recorded. Also, two calls at the same moment can slip past a cap. Small at a $5 cap, but worth a fix.
- **Phase 0 hand test not done:** run the brief by hand on about 20 posts to check quality before building more.
- **Still to decide:** first 2–3 platforms, posts per week, and monthly budget per workspace.
- No hosted invite screen yet: inviting someone means following `docs/family-invites.md` in the Supabase dashboard.
- BYOK (own key per workspace) is decided but not built.

## 7. Next steps (in order)

1. **Brief the Build Lead** on everything in "The Build Lead doesn't know the latest" above, and point it at `docs/mocks/README.md` as the source of truth for screens.
2. **Ask for a small fix PR:** named models instead of `openrouter/auto`, and record cost even if the ledger write fails.
3. **Do the 20-post hand test** (Phase 0) and decide first platforms and budgets.
4. **Start Phase 2:** handles, "What's on your mind?", idea pitching, the shape-the-post questions, and the editable brief, built to match the mocks.
5. **Set up custom SMTP** (e.g. Resend or similar) before inviting the kids, then invite them.
6. Keep the loop: Build Lead opens a PR, Claude reviews, Dave merges, and Dave runs any new migration file in the Supabase SQL Editor.

## 8. Memory snippet

> **Paste this as your first message in a new chat:**
>
> We're building MadAcorns, a private AI social post generator for me (Dave) and my adult kids, each in their own Workspace. Repo alchemydms-gif/mad-acorns: Next.js on Node 24, Supabase (auth + database with row-level security), OpenRouter via one gateway (`src/lib/ai/gateway.ts`) with per-workspace spend caps, hosted on Vercel at mad-acorns.vercel.app. Phase 1 is done and the first real logged call worked on Dec 4, 2026. A Grok "Build Lead" bot opens PRs, you review them in plain language, and I merge. Migrations are run by hand in Supabase. Settled: Workspace > handles > posts, no direct posting, optional bring-your-own key, admin sees spend only, ideas-first flow, tone chips; `docs/mocks/README.md` wins on UI. Next: brief the Build Lead, swap `openrouter/auto` for named models, fix unlogged-cost gap, 20-post hand test, Phase 2 screens, SMTP before inviting kids. I'm new to coding, so go one step at a time.
