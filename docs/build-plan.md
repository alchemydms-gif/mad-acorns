# Grok Bot kickoff prompt and phased build plan

Dec 2, 2026 · Dave

> Exported from the Claude Doc at https://claude.ai/artifact/JiZe1P3QUojEd825HpbUKt on 2026-12-02. The doc is the living version; this file is a snapshot for coding agents. See also [requirements.md](requirements.md).

## Summary

Grok Bot can run this build, but not on its own: the code itself should be written by **Grok Build Cloud Agents**, which Grok Bot hands work to. Grok Bot is a general-purpose "AI teammate" on a shared cloud computer; the official docs say it can "hand coding work to Cursor Cloud Agents", and those agents are the part that clones a GitHub repo, works on a branch and opens pull requests. I could not confirm that Grok Bot itself commits or opens PRs.

So the recommended setup is:

1. **One lead Bot** (call it "Build Lead") that owns the plan, breaks each phase into tasks, sends coding tasks to Cloud Agents, and reports back to Dave.
2. **Cloud Agents** that write code on branches and open one PR per task against Dave's GitHub repo.
3. **Dave** reviews and merges each PR and signs off each phase before the next starts. No swarm; the docs themselves warn that parallel handoffs "create duplicate work".
4. **An `AGENTS.md` file in the repo** holding the standing rules, because Grok Build reads it automatically and personal Bots no longer have an instructions field.

The three biggest risks are (a) the shared cloud computer is not a security boundary, so no production keys should ever sit on it; (b) a July 2026 incident where Grok Build uploaded whole repos to a storage bucket, since fixed; and (c) usage burn, since Bot replies, Bot-to-Bot messages and agent runs all draw from one weekly pool. Details and sources are below.

One honest push-back: the requirements doc says to run Phase 0 (test the brief by hand on about 20 real posts) before building anything. This plan keeps that as a gate. If you skip it, you risk paying an agent team to build a polished interview that doesn't beat your own prompting.

## What I confirmed about Grok Bot

Grok Bot is real and current: SpaceXAI (docs now branded "SpaceXSI", legacy domain docs.x.ai) launched it in beta on 11 August 2026, and its docs pages are dated 19 Nov to 1 Dec 2026. It is a product, not a code framework you install. The developer-facing coding tool is a separate product, Grok Build (the former Cursor, renamed 30 Nov 2026 per a third-party source).

| Question | Answer | Confidence | Source |
| --- | --- | --- | --- |
| How is an agent defined? | A named "Bot" created in the app. Personal Bots have no description or settings page; you set their job by telling them in chat and asking them to remember it. Team Bots keep a description under "About". | High | [Bots](https://docs.grok.com/grok-bot/bots) |
| Roles and multiple agents | Group chats of 2 to 6 Bots, addressed with @. Bots can message each other and there is no switch to stop it. Docs advise one owner per stage. | High | [Chat and collaboration](https://docs.grok.com/grok-bot/chat-and-collaboration) |
| Tools | Shell, files in /workspace, a browser with computer use, connectors ("Connect apps"), custom MCP servers (remote HTTPS or a command on the cloud computer). | High | [Computer and apps](https://docs.grok.com/grok-bot/computer-and-apps), [MCP](https://docs.grok.com/grok-bot/mcp) |
| Repos and code | GitHub is a built-in connection and can trigger routines. Bots "can also hand coding work to Cursor Cloud Agents". Cloud Agents clone from GitHub, work on a separate branch and open pull requests. | High for Cloud Agents; **not confirmed** that a Bot itself commits or opens PRs | [How Grok Bot works](https://docs.grok.com/grok-bot/how-grok-bot-works), [Cloud Agents](https://docs.grok.com/build/agents-window/cloud-agent) |
| Repo instruction files | Grok Build reads `AGENTS.md`, `CLAUDE.md` and `.grok/rules/*.md` from repo root down. Custom subagents live in `.grok/agents/`. | High | [Project rules](https://docs.grok.com/build/features/project-rules), [Subagents](https://docs.grok.com/build/features/subagents) |
| Human review | Settings > General > Bot > Auto-review, with custom rules set to "Allow automatically" or "Ask first" (up to 20 each). Approval cards: Allow once, Always allow, Deny. Approvals raised by a routine or another Bot expire after about 30 minutes. | High | [Approvals, security and privacy](https://docs.grok.com/grok-bot/approvals-security-and-privacy) |
| Secrets | "Never paste a secret into a chat." Use the secure secret card or Vault. Command-line credentials on the computer are shared by all Bots. | High | Same page; [Security](https://docs.grok.com/grok-bot/security) |
| Model choice | "Can I pick the model? No." Grok Bot chooses per task. Grok Build does let you pick models, including Anthropic and Google ones, on Premium and up. OpenRouter is not mentioned. | High | [FAQ](https://docs.grok.com/grok-bot/faq), [Models and pricing](https://docs.grok.com/build/agents-window/models-and-pricing) |
| Plan needed | Premium or higher on the X Subscription (or a legacy Cursor paid plan). Cloud Agents also need Premium or higher. Premium is about $30 a month per a third-party source; I did not open the official price page. | Medium on price | [Models and pricing](https://docs.grok.com/build/agents-window/models-and-pricing), [flaviocopes](https://flaviocopes.com/grok-build/) |
| Usage | One weekly pool shared by Grok, Grok Build and Grok Bot; overage from prepaid credit. Every Bot reply counts, including Bot-to-Bot messages. | High | [FAQ](https://docs.grok.com/grok-bot/faq), [Chat and collaboration](https://docs.grok.com/grok-bot/chat-and-collaboration) |

**What I could not confirm:** whether a Bot can push commits or open PRs without Cloud Agents; whether Vercel or Supabase connectors exist in "Connect apps" (they weren't named in the pages I read); exact current plan prices; the full Grok Build config reference (only partly read).

**What this means for the design.** The "agent framework" here is really two products glued together. Grok Bot is good at the coordinating job: holding the plan, chasing status, raising approvals, running scheduled checks. Grok Build Cloud Agents are the coders. If you'd rather skip a layer, you could drive Cloud Agents directly from the Grok Build desktop app with the same `AGENTS.md` and phase plan; you'd lose the persistent lead and gain simplicity. I lean toward the two-layer setup only because you asked for Grok Bot; the direct route is a genuinely reasonable alternative.

## What Dave sets up before kickoff

These are yours to do because they involve money, accounts or keys. Roughly 2 to 3 hours in total (estimate).

**Accounts and plan**

- [ ] Confirm your X Subscription is Premium or higher (Grok Bot and Cloud Agents both need it). Check current pricing on the official page before upgrading.
- [ ] In Grok Build, have source control connected to GitHub (an account admin step; on a personal account that's you).
- [ ] Create a **private** GitHub repo, e.g. `postsmith`, with a `main` branch protected so nothing merges without your approval.
- [ ] Create a Vercel project linked to that repo (Hobby plan is fine to start), with preview deploys on PRs.
- [ ] Create two Supabase projects: `dev` and `prod`. The agents only ever touch `dev`.

**Keys and spending caps**

- [ ] OpenRouter: create a dedicated workspace for development with its own key and a hard credit cap (suggest $20 to start). Create separate keys later for each family workspace, each with its own cap.
- [ ] ElevenLabs: hold off until the voice phase; when you get there, use a low-tier plan and a dedicated key.
- [ ] Put real keys only in Vercel and Supabase environment settings yourself. Give the agents dev-only keys through Grok Bot's secure secret card, never in chat, and never production keys.
- [ ] Turn on Grok's prepaid-credit limit (or leave overage off) so a runaway routine can't spend beyond the weekly pool.

**Grok Bot guardrails** (Settings > General > Bot > Auto-review > Custom rules, all set to "Ask first")

- [ ] Merging to `main`, deploying to production, or changing Vercel/Supabase production settings
- [ ] Running database migrations against any project other than `dev`
- [ ] Deleting files, branches, repos or data
- [ ] Buying anything, creating accounts, or sending messages outside the chat
- [ ] Creating routines or new Bots

**Decisions to make first** (from the requirements doc's open questions)

- [ ] First 2 to 3 platforms to target (affects which sizes and text limits Phase 2 builds)
- [ ] Monthly generation budget (sets the default spend caps)
- [ ] Whether Phase 0 (manual brief test) is done, and its result

### Connecting the madacorns repo to Grok Build

Steps marked (confirmed) are from the official docs; (inferred) are my reading of them.

1. **Check your plan.** Cloud Agents need Premium or higher; Free and Plus don't include them. (confirmed)
2. **Connect GitHub.** Go to [grok.com/dashboard/integrations](https://grok.com/dashboard/integrations), click **Connect** next to GitHub and sign in. On a personal account you are both the Grok Build admin and the GitHub owner, which the docs require. (confirmed)
3. **Install the app on just this repo.** Choose **Selected repositories** and pick `madacorns`, rather than All repositories. On GitHub the app still shows as **Cursor**; that's expected. (confirmed; picking Selected is my recommendation)
4. **Allow what it asks for.** It requests repo contents, pull requests, issues, checks, actions and read access to branch protection. It needs write access to the repo and to PRs. (confirmed)
5. **Create a Cloud Agents environment.** Go to [grok.com/dashboard/cloud-agents](https://grok.com/dashboard/cloud-agents), create a new environment, use the agent-driven setup, and select `madacorns`. In settings, set **Default repository** to `madacorns` and **Base branch** to `main`. (confirmed)
6. **Test it.** Start one cloud agent on the repo (the **Cloud** option in the Grok Build desktop app, or grok.com/build) with a harmless task: "Add a README with the project name, on a new branch, and open a pull request." If a PR appears on GitHub, it works. The docs give no formal test step. (inferred)
7. **Then connect Grok Bot.** The security docs list GitHub as a connected app for Grok Bot, but I couldn't find a documented GitHub setup step for Bots. Open **Connect apps** in Grok Bot and add GitHub if it's offered. Then ask the Build Lead to hand the README task to a Cloud Agent. If that produces a PR, the full chain works. (inferred)

If something fails, the docs' troubleshooting says: "Agent can't access repository" means the app wasn't given access to that repo; "Permission denied for pull requests" means PR write access is missing or branch protection is blocking it. An error saying the installation "is already connected to another Grok Build target" means the GitHub app is linked to a different Grok account. Sources: [GitHub integration](https://docs.grok.com/build/agents-window/integrations/github), [Cloud Agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup), [Cloud Agent settings](https://docs.grok.com/build/agents-window/cloud-agent/settings).

## The kickoff prompt

There are two pieces. Part A is the first message you paste into a new Grok Bot called "Build Lead". Part B is `AGENTS.md`, which you (or the Build Lead's first Cloud Agent task) commit to the repo root so every coding agent reads the same rules. Replace anything in \[brackets\].

### Part A: first message to the Build Lead Bot

```markdown
You are Build Lead, the single lead for building a private web app that helps me create social media posts with AI. Please remember this role, these rules and this plan; I'll refer back to them.

WHAT WE'RE BUILDING
A guided "brief builder": it interviews the user about a post, turns the answers into a structured creative brief, compiles model-specific prompts from the brief, generates copy and images, and returns a platform-ready package. Full requirements: [paste link to requirements doc, or attach as a file]. It is for me and a few family members only: invite-only, no public sign-up, no billing. Each family member gets a separate workspace with their own brand profile and a monthly spending cap.

STACK (proposed; flag it if you see a better fit, but don't change it without my OK)
Next.js (App Router, TypeScript) on Vercel; Supabase for Postgres, auth and storage; OpenRouter as the only model gateway for text and images; ElevenLabs for voice later. Repo: [github.com/you/repo], default branch main (protected).

HOW WE WORK
1. We build in phases (plan below). Work on one phase at a time. Don't start the next phase until I reply "Phase N approved".
2. At the start of each phase, post a short plan: the tasks, in order, each small enough for one pull request. Wait for my OK.
3. Hand each coding task to a Grok Build Cloud Agent on its own branch. One task, one PR. Run tasks in sequence unless I approve running two in parallel.
4. When a PR is ready, check it against the task's acceptance criteria and the CI result, then send me the PR link with a 3-line summary: what changed, how you tested it, anything I should look at. I merge; you never merge.
5. At the end of each phase, send me a phase report: acceptance criteria with pass/fail and evidence (links, screenshots of the preview deploy), money spent on OpenRouter during the phase, open issues, and what you'd change in the next phase.
6. You are the only Bot on this project. Don't create other Bots, group chats or routines without asking.

HARD RULES
- Never handle production keys. Use only the dev keys I give you through the secure secret card. Never paste or echo a key in chat, code, logs or commits.
- Never touch the prod Supabase project, Vercel production settings, DNS or billing.
- Never delete branches, data or files outside the task's scope without asking.
- Every call to OpenRouter must go through one server-side module that checks the workspace's spending cap before the call and records the cost after it.
- If you're unsure, ask me one clear question rather than guessing. If a task is blocked for more than one attempt, stop and tell me.
- Keep me informed but brief. One message per PR, one per phase report, plus questions.

START NOW WITH PHASE 1 PLANNING
First, have a Cloud Agent commit the AGENTS.md I'm attaching to the repo root in its own PR. Then post your Phase 1 task list for my approval.

[Paste the phase plan section of this doc here.]
```

### Part B: AGENTS.md for the repo root

```markdown
# AGENTS.md

## Product
Private AI social post generator for one owner and a few family members. Invite-only. Separate workspaces per person, each with its own brand profile, posts and monthly spend cap. Core object: the creative brief. Every prompt is compiled from the brief; users fix outputs by editing the brief, not prompts.

## Stack
- Next.js (App Router), TypeScript strict, Tailwind
- Supabase: Postgres, Auth (magic link, invite-only), Storage
- OpenRouter for all text and image models (OpenAI-compatible API)
- Deployed on Vercel; every PR gets a preview deploy

## Rules for every task
- One task per branch and PR. Keep PRs under ~400 changed lines where possible.
- Never commit secrets. Read keys from environment variables only. Keep .env.example up to date with names, never values.
- All model calls go through lib/ai/gateway.ts. It must: check the workspace's remaining monthly cap before calling, refuse if the call could exceed it, and log model ID, prompt, tokens or image count, and cost to the generations table.
- Model IDs live in a config table (asset type, quality tier, model ID, max cost), never hard-coded in components.
- Every table with user data has a workspace_id and a Row Level Security policy so one workspace can never read another's rows. Add a test that proves it.
- Database changes are Supabase migrations in supabase/migrations. Only run them against the dev project.
- Write tests for new logic (Vitest for units, Playwright for one happy-path flow per feature). CI must pass before you ask for review.
- No new paid services or dependencies over 1 MB without the owner's approval.
- Don't add features outside the current task. Note ideas in the PR description instead.

## PR description template
What changed / How I tested it / Acceptance criteria (each with pass or fail) / Risks or follow-ups
```

## Phased build plan

Five phases, each ending with your review before the next starts. Phase 0 is yours alone; Phases 1 to 4 go to the Build Lead. Publishing, analytics, video and voice are deliberately out of this kickoff and get their own plan once the MVP is in use. The durations are my guesses for an agent team with you reviewing a few times a week, not measured.

One change from the requirements doc's order: workspaces and spend caps go into the **data model in Phase 1**, even though the invite screens come in Phase 4. Retrofitting per-workspace data separation later is the most expensive kind of rework.

### Phase 0: Prove the brief (you, 1 to 2 weeks, no agents)

Run the question set and prompt templates by hand in a chat for about 20 real posts.

| Acceptance criterion | How you check |
| --- | --- |
| Briefed outputs beat your own direct prompting on at least 14 of 20 posts | Side-by-side, judged by you |
| You answered 6 or fewer questions on repeat posts | Count them |
| You know your first 2 to 3 platforms and monthly budget | Written down |

If the first criterion fails, stop and rethink before paying for a build.

### Phase 1: Foundation (about 1 week)

Next.js app on Vercel, Supabase auth, workspace data model, the AI gateway with spend caps, CI.

| Acceptance criterion | Evidence the Build Lead provides |
| --- | --- |
| An invited email can sign in by magic link; an uninvited email cannot | Preview-deploy screenshots |
| Every user-data table has `workspace_id` and RLS; a test proves workspace A can't read B's rows | Test output in CI |
| One gateway module handles all OpenRouter calls, refuses a call that would exceed the workspace cap, and logs model, tokens and cost | Unit tests plus one logged test call |
| Model choices live in a config table, not in code | Screenshot of table and the code path |
| CI runs lint, type check and tests on every PR; `main` is protected | Repo settings screenshot |
| No secrets in the repo | Secret scan result in the PR |

### Phase 2: Brand profile, interview and brief (about 1 to 2 weeks)

| Acceptance criterion | Evidence |
| --- | --- |
| A brand profile (voice, audience, colors, logo, banned words, example posts) can be saved per workspace | Demo on preview deploy |
| Quick mode asks at most 3 questions; full mode at most 15; a repeat user with a saved profile answers about 5 | Screen recording of each |
| Every question has "suggest for me"; the concept step has "give me 3 ideas" | Demo |
| The compiled brief is shown and editable before anything is generated | Demo |
| The brief is stored as versioned structured data (JSON schema), not free text | Schema file in PR |

Recorded 5 December 2026, before "Make the post": the brief also stores angle, key message, visual concept, and the picture prompt. The caption prompt is compiled per handle in code. The picture prompt is written in the brief call and rewritten with the cheap text row only when the picture changes. The cost line counts one caption per handle plus one image. Those fields live in the existing brief version body, so no new table is required for them. Kept posts are still only a count on the handle, so caption prompts include no examples until a kept-post store exists.

Recorded 9 December 2026. Photo adjustments (crop, quarter-turn rotation, brightness) are drawn in code on an uploaded photo. They do not call a model. The original file stays. Settings are a column on the picture version (`supabase/migrations/20261209181000_photo_adjustments.sql`). The plan is in [requirements](requirements.md). The live site is [www.madacorns.com](https://www.madacorns.com).

Recorded 10 December 2026. The How-to tab is done. Signed-in members open it from the header. Topics, steps, and picture captions live in `src/lib/how-to.ts`. Phone screenshots are committed under `public/how-to/`. Regenerate them with `npm run howto:screenshots` against the local app and its test stand-ins (no OpenRouter key and no paid calls). That script sets `MAD_ACORNS_HOWTO_PICTURE=1` so the practice AI picture is the CC0 picnic photo in `tests/fixtures/howto-picnic.md`. Other browser tests still use the one-pixel stand-in. The live site is [www.madacorns.com](https://www.madacorns.com).

Recorded 7 December 2026. The brand-profile logo is a workspace library plus a usual logo on each handle, split so later drawing does not rebuild the tables. **8a** is the library: name, main PNG, optional light and dark PNGs, private `workspace-logos` bucket, short-lived links, and per-handle corner, size (about 12% of picture width), and gap (about 3%). SVG uploads become PNG and are not stored. A handle may have no logo. Deleting a logo clears that handle choice and the files. The section sits on the Handles page. **8b** draws the logo in code onto a finished copy, keeps the clean picture, leaves the corner clear in the prompt, picks light or dark from the corner, allows one logo per corner up to four, uses the first handle's logo when a post has several handles and saves a change as that handle's new usual logo, uses a single low-contrast version as-is with a note and no box, turns on "Use exactly as-is" for a post photo with "Save to logo library", and keeps the clean picture with a free retry if the drawing fails. **8c** drags and resizes each logo on the draft, including by touch. Saving redraws from the clean copy in code at no model cost and without using the monthly cap, and stores that picture version's box as fractions of the picture. Other versions stay as they are. Reset to corner returns to the starting corner. Light or dark is chosen again for the new spot. 8a does not draw on pictures.

Phase 2 task 9, Who pays for AI, decided 2026-12-05: deferred. Every workspace stays on Dave's OpenRouter key with the per-workspace monthly cap. No workspace keys are saved. Settings stays a disabled "later" item. Admin's "Pays" column and workspace cards show Dave's key. Own-key options (encrypted with an environment lock key, or Supabase Vault; OpenRouter-only first) will be revisited when video arrives. Details are in `docs/mocks/README.md`.

### Phase 3: Text and image generation (about 2 weeks)

| Acceptance criterion | Evidence |
| --- | --- |
| Idea to downloadable package (caption, hashtags, alt text, single image or carousel) for your first 2 to 3 platforms, sized correctly | Downloaded package |
| You can do it in under 10 minutes end to end | Timed run by you |
| Estimated cost is shown before generating; actual cost is logged and matches the OpenRouter dashboard within about 5% | Side-by-side numbers |
| One asset can be regenerated without redoing the rest | Demo |
| Switching an image model is a config change only, tested with at least 2 models | PR showing no code change |
| Library shows every post with its brief, prompts and model versions | Demo |
| Platform text limits and sizes are editable config, not hard-coded | Config file |

### Phase 4: Family workspaces (about 1 week)

| Acceptance criterion | Evidence |
| --- | --- |
| You can invite a family member, who gets their own workspace and sees nothing of yours | Test with a second account |
| Each workspace has its own monthly cap; generation stops cleanly at the cap with a clear message | Test with a $1 cap |
| You can see spend per workspace for the month | Admin screen |
| One family member has made a real post with it | Their feedback |

### Not in this kickoff

Publishing and analytics (unified posting API), short video, ElevenLabs voice-over and music, templated quote or stat cards. Plan these after Phase 4 based on what you actually use.

## Weaknesses and risks

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Shared cloud computer | All your Bots share one computer, its files and its command-line logins. The docs say "Do not use separate Bots as a security boundary." | One Bot only; dev keys only, through the secure card; remove them when the build ends. |
| Grok Build's repo-upload incident (July 2026) | A researcher found version 0.2.93 sending whole Git repos, history included, to a cloud bucket. SpaceXAI fixed it and says the data was deleted; [eWeek](https://www.eweek.com/news/grok-build-1-0-security/) notes no independent audit confirms deletion. | Keep the repo free of secrets from day one; this is a private personal app, so exposure is lower than for company code. |
| No model choice in Grok Bot | You can't pick which model plans and reviews; quality may vary. | The coding happens in Cloud Agents, where model choice exists. Judge by PR quality in Phase 1. |
| Usage burn | Bot replies, Bot-to-Bot messages, routine runs and agent work all draw from one weekly pool. | One Bot, no routines, sequential tasks; check usage after Phase 1. |
| Approval timeouts | Approvals raised by a Bot expire after about 30 minutes, so work can stall while you're away. | Expect stalls; the Build Lead should batch questions into one message. |
| Beta product, fast-changing | Launched in August, rebranded twice, features and plans still moving. Third-party sources already conflict on platforms and prices. | Re-check the docs before kickoff; keep everything in GitHub so you can switch tools mid-build. |
| Prompt injection | Agents read web pages and repo files; Cursor's own docs say defenses "reduce but do not eliminate" the risk. | Ask-first rules on anything consequential; no production access. |
| Build-versus-buy | The requirements doc already notes Canva, Buffer and others do AI posts. An agent build still costs your review time every week. | Phase 0 is the gate. Be willing to stop there. |

**Where I'm guessing.** Phase durations, the 2 to 3 hours of setup, and the $20 starting OpenRouter cap are estimates, not measured. The stack (Vercel plus Supabase) is a sensible default for this size of app but I haven't compared it against alternatives for this doc.

## Sources

Official docs (opened 2 Dec 2026): [Grok Bot overview](https://docs.grok.com/grok-bot/overview), [How Grok Bot works](https://docs.grok.com/grok-bot/how-grok-bot-works), [Bots](https://docs.grok.com/grok-bot/bots), [Chat and collaboration](https://docs.grok.com/grok-bot/chat-and-collaboration), [Approvals, security and privacy](https://docs.grok.com/grok-bot/approvals-security-and-privacy), [Security](https://docs.grok.com/grok-bot/security), [FAQ](https://docs.grok.com/grok-bot/faq), [Grok Build overview](https://docs.grok.com/build/overview), [Project rules](https://docs.grok.com/build/features/project-rules), [Subagents](https://docs.grok.com/build/features/subagents), [Permissions](https://docs.grok.com/build/features/permissions), [Cloud Agents](https://docs.grok.com/build/agents-window/cloud-agent), [Models and pricing](https://docs.grok.com/build/agents-window/models-and-pricing), [Release notes](https://docs.grok.com/developers/release-notes).

Third-party: [eWeek on Grok Build 1.0 security](https://www.eweek.com/news/grok-build-1-0-security/), [flaviocopes, How to use Grok Build](https://flaviocopes.com/grok-build/), [Unico Connect on Grok Bot teams](https://unicoconnect.com/blogs/grok-bot-agentic-chat-teams), [Fonearena launch coverage](https://www.fonearena.com/blog/489369/spacexai-grok-bot-ai-agents.html), [Zapier on Grok Bot](https://zapier.com/blog/grok-bot/).

Requirements: [AI Social Post Generator: Product Requirements (v1)](https://claude.ai/artifact/TQDur5ayGt6YZhDJef2xtG).
