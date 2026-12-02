<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# AGENTS.md

## Product
Private AI social post generator for one owner and a few family members. Invite-only. Separate workspaces per person, each with its own brand profile, posts and monthly spend cap. Core object: the creative brief. Every prompt is compiled from the brief; users fix outputs by editing the brief, not prompts.

Requirements and build order live in docs/requirements.md and docs/build-plan.md, and those docs are the source of truth.

## Stack
- Next.js (App Router), TypeScript strict, Tailwind
- Supabase: Postgres, Auth (magic link, invite-only), Storage
- OpenRouter for all text and image models (OpenAI-compatible API)
- Deployed on Vercel; every PR gets a preview deploy

## Current state of the repo
In `mad-acorns`, the starter app from PR #1 (Next.js, local Supabase, OpenRouter catalog, notes demo) is scaffolding and will be reshaped in Phase 1.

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

Agents must never commit secrets, never merge to main, and never deploy.

## PR description template
What changed / How I tested it / Acceptance criteria (each with pass or fail) / Risks or follow-ups
