# Phase 2 report

5 December 2026. For Dave.

Phase 2 is the part of MadAcorns you can click through: your handles, what's on your mind, five ideas, the short questions, and an editable brief. Making the post itself is still marked Later.

This report is taken from the merged pull requests [#26](https://github.com/alchemydms-gif/mad-acorns/pull/26) through [#39](https://github.com/alchemydms-gif/mad-acorns/pull/39), the database files in `supabase/migrations`, and the model rows those files leave in `model_configs`. The live site is [mad-acorns.vercel.app](https://mad-acorns.vercel.app). Pull request #31 was closed without merging. It duplicated #30.

The build plan asks for a phase report and does not name a file for it. This is that report.

## What you can do now

Sign in, pick a workspace, and walk this path.

1. **Handles.** Add a label such as @dave.grows on Instagram. Nothing signs in to Instagram, Facebook, or any other site, and nothing posts for you. You can save example posts, private screenshots, optional default tones, who it's for, and words to avoid. **Learn from these** writes a short style summary you can correct.
2. **New post.** A note, photos, and links. All optional. Instagram, TikTok, Facebook, X, and Threads links are kept, with a hint to add a screenshot, because those sites usually will not let the app read them. An article link can be read when you ask for ideas.
3. **Ideas.** Show me ideas, or I've got nothing, inspire me. You get five ideas. Each one can be used, remixed, or used as a prompt for more like it. Save for later is a separate click. Show different ideas asks for a new set.
4. **Shape the post.** Five short screens: handles, tone, post type, look, then optional extras. Short video is on the list and cannot be picked. Suggest for me fills a blank on the spot and does not call a model. Skip to the brief is always there.
5. **Check the brief.** You can edit the hook, tones, goal, takeaway, handles, post type, look, must-include, call to action, angle, key message, and visual concept. Saving keeps a new copy and leaves the old copy as it was. The caption prompt (one per handle) and the picture prompt are shown and cannot be typed over. Change the brief, and those prompts follow.
6. **Make the post** is on that screen and does nothing yet. It says making the post comes in a later update.

History and Settings in the top bar still say they come later. Admin is the old try-a-generation box, and only you see it.

| What | Pull request |
| --- | --- |
| A workspace can store handles, optional profile fields, and private example screenshots | [#26](https://github.com/alchemydms-gif/mad-acorns/pull/26) |
| If MAI blocks a picture for content moderation, the app tries the other image model once | [#27](https://github.com/alchemydms-gif/mad-acorns/pull/27) |
| The Handles screen: add, edit, remove, and save the optional profile. Learn from these was not on yet | [#28](https://github.com/alchemydms-gif/mad-acorns/pull/28) |
| What's on your mind: note, photos, and links, saved before any ideas | [#29](https://github.com/alchemydms-gif/mad-acorns/pull/29) |
| Try a generation moved onto Admin. A family member who opens that page sees "Not allowed" | [#30](https://github.com/alchemydms-gif/mad-acorns/pull/30) |
| Five ideas from the saved note, photos, and links, including remix and more like this | [#32](https://github.com/alchemydms-gif/mad-acorns/pull/32) |
| The five shaping screens, and a brief saved as a new version each time it is written | [#33](https://github.com/alchemydms-gif/mad-acorns/pull/33) |
| Check the brief: read it and edit it before anything is generated | [#34](https://github.com/alchemydms-gif/mad-acorns/pull/34) |
| The cost line is labeled as a maximum, with a typical price only after enough real calls | [#35](https://github.com/alchemydms-gif/mad-acorns/pull/35) |
| Angle, key message, visual concept, a picture prompt, and one caption prompt per handle | [#36](https://github.com/alchemydms-gif/mad-acorns/pull/36) |
| An idea is reused later only after Save for later | [#37](https://github.com/alchemydms-gif/mad-acorns/pull/37) |
| New post starts blank. Continue your last draft brings the unfinished one back | [#38](https://github.com/alchemydms-gif/mad-acorns/pull/38) |
| Learn from these writes the handle's style summary from pasted posts and private screenshots | [#39](https://github.com/alchemydms-gif/mad-acorns/pull/39) |

The frame those screens sit in (sign-in, the top bar, and the workspace picker) was already merged in [#24](https://github.com/alchemydms-gif/mad-acorns/pull/24), just before this phase.

Pictures from a click-through are attached on the pull request for Handles (#28), What's on your mind (#29, including a phone-width window), ideas (#32), shaping (#33), Check the brief (#34 and #35), save for later (#37), a blank New post (#38), and Learn from these (#39). The creative-direction change (#36) was checked with the same automated browser suite CI runs. This report does not add a new set of pictures.

## Checklist from the build plan

The original Phase 2 list was written on 2 December. On 3 December the approved mocks replaced the long question form. On 5 December the brief gained angle, key message, visual concept, and the picture prompt. The scores below follow those later decisions. Where the 2 December wording and the later decision differ, the later decision is the one that was built.

| What the plan asked for | Result | Evidence |
| --- | --- | --- |
| A brand profile can be saved per workspace: voice, audience, colors, logo, words to avoid, example posts | Pass for the profile you asked for on 3 December. It is saved on each handle, inside the workspace. Voice is the style summary. Audience is the optional "who it's for" note. Words to avoid and example posts (plus private screenshots) are saved. Colors and a logo were left out on purpose. | [#26](https://github.com/alchemydms-gif/mad-acorns/pull/26), [#28](https://github.com/alchemydms-gif/mad-acorns/pull/28), [#39](https://github.com/alchemydms-gif/mad-acorns/pull/39) |
| Quick mode asks at most 3 questions, full mode at most 15, and a repeat user answers about 5 | Replaced on 3 December. There is no Quick mode and no Full mode. The path is five short screens, the extras are optional, and Skip to the brief is always available. | [docs/mocks/README.md](mocks/README.md), [#33](https://github.com/alchemydms-gif/mad-acorns/pull/33) |
| Every question has Suggest for me, and the concept step can offer 3 ideas | Pass against the mocks. Suggest for me is on the first four shaping screens and does not spend money. The last screen does not have it, which is how that screen was drawn. Ideas come five at a time, with Use this, Remix, More like this, and Show different ideas. | [#32](https://github.com/alchemydms-gif/mad-acorns/pull/32), [#33](https://github.com/alchemydms-gif/mad-acorns/pull/33) |
| The brief is shown and can be edited before anything is generated | Pass. Make the post does not run. The caption prompts and the picture prompt are visible and read-only. | [#34](https://github.com/alchemydms-gif/mad-acorns/pull/34), [#36](https://github.com/alchemydms-gif/mad-acorns/pull/36) |
| The brief is stored as versioned structured data, with a schema, rather than one blob of free text | Pass. Each save adds a version. The shape is checked in `src/lib/brief-schema.ts`. Angle, key message, visual concept, and the picture prompt live in that same version. Older briefs that lack those fields still open, with the new fields empty. | [#33](https://github.com/alchemydms-gif/mad-acorns/pull/33), [#36](https://github.com/alchemydms-gif/mad-acorns/pull/36), migration `20261205203000_post_briefs.sql` |
| One caption per handle is compiled in code. The picture prompt is written with the brief and rewritten with the cheap text model only when the picture changes. The cost line counts one caption per handle plus one image. Kept posts are still only a count, so caption prompts include no examples yet | Pass. A rewrite runs when the visual concept, the look, the key message, or the post type changes. Other edits do not call a model. Aspect ratio is added in code from the platform and the post type. | [#36](https://github.com/alchemydms-gif/mad-acorns/pull/36), recorded in the Phase 2 section of [docs/build-plan.md](build-plan.md) |

## Database changes, in order

Every change to the database is a file under `supabase/migrations`. You run each new file yourself in the Supabase SQL editor, on the dev project, after it merges. Running one twice is safe: a second run sets the same things and does not delete rows. This report cannot see the hosted database, so it cannot confirm which of these have already been run there. If a screen says the latest database update still needs to be run, the matching file below is the one to run.

These eight were already in place before Phase 2. They came with the foundation (workspaces, sign-in, the model table, and the spend ledger).

| File | What it does |
| --- | --- |
| `20261202120000_create_notes.sql` | The starter notes table from the first app. The next file removes it. |
| `20261202223000_workspaces.sql` | Workspaces, members, and the generations ledger that records each paid AI call. Removes the starter notes table. |
| `20261202231831_admin_access.sql` | Only an app admin can create a workspace or change its monthly cap. Only the server can write the cost ledger. |
| `20261202232603_invites.sql` | The invite list for magic-link sign-in. Public sign-up stays off. |
| `20261203013000_model_configs.sql` | The model table: which model serves each kind of work, and the most one call may cost. The first rows were placeholders. |
| `20261203030000_gateway_spend_read.sql` | Lets the server read this month's spend before it calls a model. |
| `20261203180000_model_cost_ceiling.sql` | Makes each model's max cost a hard ceiling for one call. Video and audio stay at zero, so those calls are refused. |
| `20261204170000_named_model_prices.sql` | Replaces the placeholder text models with named Claude models and real ceilings. |

These four set the image models. They merged on 4 and 5 December, just before the Handles work, and they are what the app uses now.

| File | What it does |
| --- | --- |
| `20261204200000_image_api_tiers.sql` | Points the cheap image row at FLUX 3.1 and caps one call at $0.009375. |
| `20261204220000_image_standard_best_models.sql` | Points everyday images at MAI-Image 2.7 and the top image row at GPT Image 2.6 Sunburst. |
| `20261204233000_image_final_ceilings.sql` | Sets the ceilings you chose after measuring a simple picture: $0.07 for MAI, $0.15 for GPT Image. |
| `20261205010000_image_moderation_fallback.sql` | If one image model blocks a prompt, the other may be tried once. The cheap FLUX row has no fallback. |

These seven are the Phase 2 screens. Run them in this order if any are still waiting.

| File | Pull request | What it does |
| --- | --- | --- |
| `20261205020000_handles.sql` | [#26](https://github.com/alchemydms-gif/mad-acorns/pull/26) | Handles for a workspace, the optional profile, and a private bucket for example screenshots. A handle is a label. No platform login is stored. |
| `20261205140000_post_inputs.sql` | [#29](https://github.com/alchemydms-gif/mad-acorns/pull/29) | The note, photos, and links for What's on your mind. Photos go in a private bucket. Each photo is at most 4 MB. |
| `20261205180000_post_ideas.sql` | [#32](https://github.com/alchemydms-gif/mad-acorns/pull/32) | The ideas pitched from that note, and a short note when a link could not be read. |
| `20261205203000_post_briefs.sql` | [#33](https://github.com/alchemydms-gif/mad-acorns/pull/33) | The working brief, plus a new version every time it is written. |
| `20261205220000_post_ideas_saved_at.sql` | [#37](https://github.com/alchemydms-gif/mad-acorns/pull/37) | Save for later. Existing ideas start unsaved, so old test ideas stop showing up in later prompts. |
| `20261205223000_post_input_drafts.sql` | [#38](https://github.com/alchemydms-gif/mad-acorns/pull/38) | New post can set the previous unfinished capture aside and start blank. |
| `20261205233000_handle_learned_from.sql` | [#39](https://github.com/alchemydms-gif/mad-acorns/pull/39) | Records when Learn from these last ran, and which examples it read, so the page can say they have changed. |

One workspace still cannot read another's rows. The automated check for that passed on the merge of #39.

## Models and what a click can cost

Model names live in the `model_configs` table. The app reads that table. Screens do not have model names written into them. Video and audio rows are still unpriced, so those calls are refused before anything is sent.

Ceilings below are the most one call is allowed to cost. A normal call should land under the ceiling. The app refuses the click first if the worst case would go over the ceiling or over the workspace's monthly cap.

| Kind of work | Quality | Model | Most one call may cost |
| --- | --- | --- | --- |
| Text | Draft, the cheap row | Claude Haiku 5.5 (`anthropic/claude-haiku-5.5`) | $0.001140 |
| Text | Standard | Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`) | $0.045600 |
| Text | Best, the top row | Claude Opus 5.5 (`anthropic/claude-opus-5.5`) | $0.182400 |
| Image | Draft | FLUX 3.1 (`black-forest-labs/flux-3-1-image`) | $0.009375 |
| Image | Standard | MAI-Image 2.7 (`microsoft/mai-image-2.7`) | $0.070000 |
| Image | Best, the top row | GPT Image 2.6 Sunburst (`openai/gpt-image-2.6-sunburst`), quality high | $0.150000 |

You measured a simple picture on 4 December. MAI cost $0.0349 and GPT Image at high quality cost $0.0412. The $0.07 and $0.15 ceilings are the limits you set above those measurements, so a more complex picture still fits. The text ceilings and the FLUX ceiling sit 25 percent above the OpenRouter prices read on 4 December.

Which button uses which row:

| Button | Model row | Ceiling for that click |
| --- | --- | --- |
| Show me ideas, Inspire me, Show different ideas | Top text, Opus. Photos on the note are sent to that same model so it can look at them | $0.182400 |
| Remix, More like this | Cheap text, Haiku | $0.001140 |
| See the brief, Skip to the brief | Top text, Opus. One retry if the reply is not a usable brief, so a bad reply can cost two calls | $0.182400 each |
| Rewriting the picture prompt after a picture-related edit | Cheap text, Haiku | $0.001140 |
| Learn from these | Standard text, Sonnet. You approved this on 5 December | $0.045600 |
| Try a generation, on Admin only | Whichever row you pick on that form | That row's ceiling |

Learn from these sends at most 6 pasted posts (400 characters each) and the 2 newest screenshots. Haiku's ceiling is too small for that set, which is why Sonnet is the row in use. About $0.0456 is the ceiling for one learn, not a quote of the typical bill.

### How Check the brief prices a future post

The big number is a ceiling for a post that does not exist yet. Make the post does not spend it.

Maximum = number of versions × (number of handles × top text ceiling + one top image ceiling).

The caption uses the top text ceiling, $0.182400. The picture uses the top image ceiling, $0.150000. The screen rounds to the cent.

| Handles | Versions | What the screen says |
| --- | --- | --- |
| 1 | 1 | Up to $0.33 per version |
| 2 | 1 | Up to $0.51 per version |
| 1 | 2 | Up to $0.66 |

The line under it says the small picture-prompt rewrite is outside that maximum.

**Typically about $X per version** appears only after this workspace has at least 3 logged text calls and 3 logged image calls. It uses the last 30 days, and at most the 200 newest logged calls. A call the model refused is left out. The math is the average recent text cost times the number of handles, plus the average recent image cost. Until captions exist, the text half is ideas, briefs, and any small rewrites, so the typical line will not yet mean "a finished caption." There is no stand-in number. A new workspace sees only the maximum.

The questions screen still says "Each version costs about $0.05". That sentence is the one drawn on the mock for that screen. The live estimate is on Check the brief.

Paid by says Dave's key, and the panel shows how much of this workspace's monthly cap is left. If the maximum would go over the cap, the page says so. The header on every screen shows this month's spend against the cap for the workspace you are in.

### Caption lengths the brief writes in

Pull request #36 said these defaults would be listed here. Where [docs/requirements.md](requirements.md) gives a number, the compiler uses it. Where that table gives no number, the compiler uses a conservative everyday limit. Hashtag counts are also kept under the platform maximum. The list lives in `src/lib/platform-norms.ts`. Changing it is a code change today. An editable settings screen for these numbers is still ahead.

| Platform | Caption length used | Hashtags the prompt asks for | Where the number came from |
| --- | --- | --- | --- |
| Instagram | 2,200 characters | At most 5, at the end. The platform allows about 30 | Length from the requirements table. The hashtag count is a tighter default |
| Threads | 500 | At most 1 | Length from the table. Hashtag count is a default |
| Facebook | 500 | At most 2 | The table says long text is allowed and gives no number. 500 is a default |
| TikTok | 2,200 | At most 4, and the first line is the hook | The table says long captions are allowed and gives no number. 2,200 is a default |
| X | 280 | At most 2, inside the character limit | Length from the table |
| Pinterest | 500 for the description, plus a title of at most 100 | At most 3 | Title and description lengths from the table. Hashtag count is a default |
| Bluesky | 300 | At most 1 | Length from the table. Hashtag count is a default |
| YouTube Shorts | 100, treated as the title | None | Length from the table |
| LinkedIn | 3,000 | At most 3, at the end | Length from the table. Hashtag count is a default |

The picture prompt's aspect ratio is also chosen in that file from the platform and the post type. Examples: Instagram single image and carousel use 4:5, an Instagram story uses 9:16, TikTok and YouTube Shorts use 9:16, X's single image uses 16:9, Pinterest uses 2:3.

## Decisions you made along the way

These are the choices this phase was built to. The dates are the ones written in the docs and the pull requests.

**2 December.** Personal and family use only. No billing and no public sign-up. OpenRouter is the only model doorway. You approve each phase. You merge. Agents do not.

**3 December.** The on-screen word is Workspace. A workspace has handles. A finished package is tagged to one handle, and the brief can name more than one, with one caption prompt each. Handles are labels. The app does not post to the platforms. Ideas come first, which replaces the old 15-question form and the Quick and Full modes. Tone is chips, one or more, with an optional default on the handle. The handle's style is learned, so you are not asked to write a voice or an audience. You edit the brief. The prompt is visible and read-only. Admin can see spend, and cannot open a family member's posts. The mocks win on screens and wording. Database files are run by hand.

**3 December, on the handles file.** Each word to avoid is at most 40 characters, and a handle keeps at most 100 of them.

**4 December.** Named models replaced `openrouter/auto`, so a call's cost can be bounded. You measured MAI at $0.0349 and GPT Image at $0.0412, and set the ceilings at $0.07 and $0.15. If MAI blocks a prompt, GPT Image is tried once, and the other way around. The cheap image row does not fall back.

**5 December, on the brief.** The same brief call fills angle, key message, visual concept, and the picture prompt. A caption prompt is compiled in code, one per handle. A picture-related edit rewrites only the picture prompt, on the cheap text row. The cost line is one caption per handle plus one image. Kept posts stay a count until a real list of them exists. Those fields did not need a new table.

**5 December, who pays.** You chose to stay on your OpenRouter key, with the monthly cap on each workspace. A workspace does not paste its own key. Settings stays a disabled Later item. Revisit own keys when video arrives. The two options to look at then are an encrypted key locked by an environment secret, or Supabase Vault, and OpenRouter-only first. That decision is also being written into the mocks note and the build plan in a separate open pull request, [#40](https://github.com/alchemydms-gif/mad-acorns/pull/40). This report does not edit those two files.

**5 December, Learn from these.** Sonnet on the existing standard text row is approved, at a ceiling of $0.0456 per learn.

Still open from the requirements list, and not settled in these pull requests: which two or three platforms matter first, how many posts a week, and what monthly generation budget feels right. The workspace cap in use for the first real tests was $5, from the 4 December setup, with the OpenRouter key also limited to $5.

## Deliberately not built yet

- **Make the post.** The button is on Check the brief, tagged Later. No caption, image, hashtags, or alt text is generated from the brief. Download and copy come with that step.
- **Who pays for AI.** Deferred on 5 December, as above. Every workspace uses your key and its monthly cap. No workspace key is stored.
- **A separate model setting for reading photos, screenshots, and links.** The mocks ask for its own row, labeled "Reading photos, screenshots and links." No model or price was named for it. Idea photos are read by the top text model. Learn from these uses the Sonnet row you approved. Admin does not gain a new picker.
- **History, the draft review, and Settings.** History and Settings are disabled in the top bar. The Recent posts column on New post is sample content in the mock, and there are no real posts to show.
- **The rest of the Admin screen.** Admin today is the try-a-generation box, and the top bar shows this month's spend for the workspace you are in. A list of every workspace's spend, cap, and key type, plus invites and model picks, is still the mock.
- **Colors and a logo** on the handle. The More section does not draw them.
- **Short video.** Shown, and cannot be picked.
- **Kept posts as examples.** Approving a post is what would teach the handle. There is no list of kept captions yet, only a count, so caption prompts include no examples. The compiler already has a place to put them once that list exists.
- **Publishing, analytics, voice, music, and templated quote cards.** The build plan leaves those until after the family workspaces are in use.
- **Inviting the kids from a screen.** There is still no invite screen. Sign-in follows [docs/family-invites.md](family-invites.md). The email sender Dave has to set up first is an open item below.

## Fixed

**Style summaries no longer stop mid-word.** Fixed by [#42](https://github.com/alchemydms-gif/mad-acorns/pull/42). If a reply is longer than the cap, it is cut at the last sentence that fits, otherwise at the last whole word, and an ellipsis is added. The ellipsis counts toward the limit. Each field is capped at 200 characters, and the saved summary at 1,200 (`FIELD_CHAR_MAX` and `SUMMARY_MAX` in `src/lib/style-source.ts`, `trimAtBoundary`). Copying that summary onto a brief uses the same 1,200-character cap and the same cut (`displayLearnedStyle` in `src/lib/brief-schema.ts`). It no longer slices the style at 500 characters.

**Strangers can no longer test an email against the invite list.** The sign-in page already showed one sentence for every address (`visibleSignInStatus` in `src/lib/sign-in.ts`). The hole was `email_is_invited`. `supabase/migrations/20261202232603_invites.sql` granted that function to `anon` and `authenticated`, and the public site key was enough to get a yes or no. `supabase/migrations/20261208183000_drop_email_is_invited.sql` revokes that access and removes the function. Sign-in no longer asks the database. It asks Supabase to email a link, with account creation left off. Only an account the invite steps already created can receive one. An unknown address gets the same sentence and no account. No new key was added on Vercel. The live site is [www.madacorns.com](https://www.madacorns.com). Run that migration after this change is deployed. Until then, the live site still calls the function.

**Revoking an invite also removes the person.** Fixed. `public.revoke_invite` removes the invite and that workspace membership. It deletes the sign-in account only when no other membership remains. Spend rows stay, with a null user shown as "Removed member". It refuses to remove the last owner. On the real project, run `select public.revoke_invite('their@email.com');` in the SQL editor. On your computer, run `node scripts/revoke-invite.mjs`. See [docs/family-invites.md](family-invites.md).

**Handle screenshots are capped at 4 MB.** Done. A file of exactly 4 MB is accepted. One byte over is refused with "Each screenshot must be 4 MB or smaller." before it is uploaded. `SCREENSHOT_MAX_BYTES` in `src/lib/handle-screenshots.ts` is 4 MB, and the private bucket uses the same cap, 4194304 bytes, in `supabase/migrations/20261208220000_screenshot_cap_4mb.sql`. The old cap was 5 MB. Vercel's request body limit is about 4.5 MB, so a file in that gap could pass the app and then fail before it was saved. 4 MB is under that limit. The request limit in `next.config.ts` stays 6 MB, which still fits a 4 MB screenshot. Run the new migration in the Supabase SQL editor before merging. Running it first is safe. Until the new app is live, a file between 4 MB and 5 MB is refused by the bucket. That error for the short gap is acceptable. Logos, new-post photos, and draft pictures stay at their own 4 MB caps.

**Use this version survives a refresh.** Done. The choice is saved on the post. After a refresh, the draft, History, Open picture, alt text, the logo's finished copy, and the next edit use that picture. If nothing was saved, or that picture was deleted, the newest picture is used, as before. Choosing a version does not call a model. Run `supabase/migrations/20261208230000_remember_chosen_version.sql` in the Supabase SQL editor before merging. The current app ignores the new columns, so running the file first does not change what people see today. The new app reads them.

**Redo both shows once.** Done. When a draft has captions for more than one handle, Redo both is on the first handle's caption only. The other handles keep their own caption controls. A post with one handle is unchanged. No database change.

**Big screenshots are shrunk before upload.** Done. An example screenshot is resized in the browser so the long side is at most 1600 pixels, then saved as a JPEG. A large phone PNG can be added. The 4 MB check stays as a backup. If the browser cannot read a HEIC file, the page says to save it as a PNG or JPEG and try again. No database change.

**New-post photos are shrunk on the device** with `src/lib/client-image-shrink.ts` before upload (What's on your mind, and Use your own photo). The 4 MB check stays. No database change.

**Two clicks can no longer both pass the monthly cap.** Done. Before a paid call, the database locks that workspace, adds up this month's settled spend and any open holds, and writes the hold in that same step. A second click that would go over the cap gets the usual monthly-cap message. When the call charges, the hold is settled to the real cost. When it does not charge, the hold is released. A hold still open after 15 minutes stops counting, so a crash cannot block the cap forever. The next reservation for that workspace also marks those old holds released. Run `supabase/migrations/20261209000000_cap_reserve_lock.sql` in the Supabase SQL editor before merging. The current app does not call the new function, so running the file first does not change what people see today. The live site is [www.madacorns.com](https://www.madacorns.com).

**Use my photo as the picture.** On Check the brief, the picture can be an AI picture or the owner's photo (a new upload or a reference photo). A photo post skips the picture model and the picture cost. The caption and alt text are written from the shrunk photo. Run `supabase/migrations/20261209010000_use_my_photo.sql` before merging. The current app ignores the new columns. The plan is in [requirements](requirements.md).

**Start from my photo.** New post has a third start beside Show me ideas and I've got nothing. The photo is uploaded first (or a previous photo is reused), an optional one-line note of at most 200 characters can be added, and one or more handles are picked. Make the post skips ideas and shaping. The photo is the picture. Each handle's caption, hashtags, and alt text come from the photo, the note, and that handle's voice, on the same vision path, with the same reserve, settle, and release. The cost line says "Up to $0.05 per version" for one handle. No database change. The note is stored on the brief.

**Photo fit.** When Use my photo follows an idea, the same vision caption call also returns `photo_fits_idea`. Only a photo that clearly has nothing to do with the idea warns. A loose, partial, mood, or unclear match stays quiet, and a missing or messy field stays quiet. The draft says "Your photo doesn't match this idea. Write from the photo instead?" **Write from the photo** keeps the photo and the handles, prefills the note with the idea title, and rewrites the caption from the photo, the note, and the handle voice, with the usual "Up to $0.05 per version" reserve. **Keep my idea** leaves the caption and costs nothing. Either choice hides the warning. No database change. The live site is [www.madacorns.com](https://www.madacorns.com).

**Caption character count.** The number under the caption is what would be pasted into that platform: the caption, plus hashtags when that platform posts them. YouTube Shorts counts the title only. Alt text, the photo brief, and the hidden on-image fields are not counted. A photo reply that echoes the brief is stored as the caption alone. Photo posts and ordinary posts use the same rule. Copy caption copies that same text.

**A photo caption looks at the photo.** The shrunk JPEG, not the 25 MB original, goes to the standard text model with the brief. That row is Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`), already in `model_configs`, with a ceiling of $0.0456. A typical call is about one or two cents. Alt text is written from the same photo on the cheap text row. Both calls count toward the monthly cap and show up the same way a caption cost does. A failed call is not charged. An AI picture does not make the vision call. No database change.

**Photo adjustments are done in code.** On a draft whose picture is an uploaded photo, Adjust photo crops (Free, Square 1:1, Portrait 4:5, Story 9:16, Landscape 16:9), turns the photo by quarter steps, and changes brightness from -50% to +50%. The crop box moves and resizes with a finger or a mouse. Reset adjustments returns to the untouched upload. The original file is not rewritten. Settings are stored on the picture version and copied onto a new version the way text is. A caption redo leaves them in place and saving them does not write a new caption. The clean JPEG is rendered on the server from the original plus those settings, with EXIF orientation applied and the long side at most 1600 pixels. The finished copy is that JPEG plus the text layers. The preview while dragging is drawn in the browser. Run `supabase/migrations/20261209181000_photo_adjustments.sql` after `20261209020000_picture_text_layers.sql`, before merging. The current app ignores the new column, so running the file first does not change what people see today. The live site is [www.madacorns.com](https://www.madacorns.com).

**Text on the picture is drawn in the app.** On the draft, Add text puts one or more lines on a photo or an AI picture. The fonts are Atkinson Hyperlegible, Libre Baskerville, Oswald, Handlee, and Playfair Display. They ship with the app under the SIL Open Font License. Drag moves a line and a corner handle resizes it, with a mouse or a finger. The app draws the words onto the finished picture. The clean picture never has the text or the logo. Saving text does not call a model and does not use the monthly cap. The same fractions are copied onto the next version. When a post has this text, picture prompts say "no words or lettering on the image". Run `supabase/migrations/20261209020000_picture_text_layers.sql` after `20261209010000_use_my_photo.sql`, before merging. The current app ignores the new column, so running the file first does not change what people see today. The live site is [www.madacorns.com](https://www.madacorns.com).

## Open items

**Custom SMTP before anyone else is invited.** Supabase's built-in email sender is for trying sign-in out. It is rate limited, about 2 messages an hour, and it is not meant for real family use (`docs/family-invites.md`, section 6). The live sender is Resend. Dave turns custom SMTP on himself in the Supabase dashboard (Authentication, then Emails, then SMTP Settings). The password stays in that form. It does not go in the repo, in chat, or in Vercel.

## Known issues and small cleanups

- **The typical price mixes every recent text call.** Until real captions exist, "Typically about" averages ideas, briefs, and picture-prompt rewrites, then multiplies by the number of handles.
- **A signed thumbnail link lasts 15 minutes.** Reload the page if a photo goes blank. Anyone who is handed that link can open that one file until it expires. People outside the workspace cannot create a link.
- **The questions screen's "$0.05" line is the mock's sentence**, not the live ceiling. The live ceiling is on Check the brief.

## Tests and the checks that must pass

Every pull request, and every update to `main`, runs four checks. On the merge of #39 (commit `ca39eec`, [the run](https://github.com/alchemydms-gif/mad-acorns/actions/runs/47551906276)) all four succeeded:

| Check | What it does |
| --- | --- |
| Lint, typecheck, test, and build | Style rules, TypeScript, the unit tests, and a production build |
| Workspace isolation | Starts a local database and proves one workspace cannot read or change another's rows, including handles, photos, ideas, briefs, and drafts |
| Magic link sign-in | A browser walk-through of sign-in and the screens, using a local inbox. The browser tests do not call OpenRouter |
| Secret scan | Reads the git history for keys |

The browser walks cover sign-in, Handles (including a too-big screenshot), What's on your mind (including a photo over 4 MB), ideas, save for later, a blank New post and Continue your last draft, the five shaping screens, editing the brief, a picture-prompt rewrite, Learn from these, and Admin. Family-member cases cover a person who cannot see Admin. Cap, refusal, provider failure, and a bad model reply each have a plain message. Model calls in those tests are stand-ins, so CI spends nothing.

Unit tests cover the brief schema, the cost math (including "Up to $0.33", "Up to $0.51", and "Up to $0.66"), the caption compiler, the style summary, and the gateway rules: the ceiling, the monthly cap, and the moderation fallback.

## Money spent on OpenRouter during this phase

This report did not open the OpenRouter dashboard or the live generations table, so it does not include a dollar total. Those two places are the bill. On the site, the top bar shows this month's spend against the cap for the workspace you are in.

Calls that can spend during this phase are the ones in the table above: a fresh set of ideas, See the brief or Skip to the brief, a picture-prompt rewrite, Learn from these, and Try a generation on Admin. Remix and More like this are about a tenth of a cent at the ceiling. Editing the brief, other than a picture-related change, does not call a model. The browser tests do not either.

The first real logged call was on 4 December, during the foundation, before these screens. The key and the first workspace cap were both set at $5 then.

## What I would do next

The build plan's next phase is text and image generation. The mocks call the same stretch the draft review and History. Publishing, analytics, short video, and voice stay on the later list.

1. **Make the post.** From the brief, produce a caption (with the hashtag guidance already in the prompt), alt text, and one image, sized from the platform and the post type. You download the package or copy the caption. Nothing posts itself.
2. **Review the draft, and redo one piece.** Regenerating the picture leaves the caption alone, and the other way around. The brief screen already shows a cost for the whole post. This step should show the cost of the piece being redone, which the mock draws.
3. **History.** Every finished post, with its brief, the prompts, and which model and version made it.
4. **Check a real post's logged cost against the OpenRouter dashboard**, within about 5 percent, which is the build plan's bar for that phase.
5. **Then the family step**, when you say Phase 3 is approved. Each workspace already has its own cap. Own keys wait for video. Before that step, three items are done and one remains:

- Stop strangers from testing whether an email is on the invite list. Done. The page already hides the answer, and `email_is_invited` is removed. Sign-in asks Supabase to email an existing account and shows the same sentence either way. The live site is [www.madacorns.com](https://www.madacorns.com).
- When an invite is taken back, also remove the person if they already accepted it. Done. Run `select public.revoke_invite('their@email.com');` in the SQL editor, or `node scripts/revoke-invite.mjs` on your computer. `revoke_invite` removes that membership, deletes the sign-in account only when they have no other workspace, and keeps each workspace's spend total the same. It will not remove the last owner.
- Bring the handle-screenshot cap under Vercel's request body limit of about 4.5 MB. Done. Each example screenshot is at most 4 MB. Run `supabase/migrations/20261208220000_screenshot_cap_4mb.sql` in the Supabase SQL editor before merging.
- Custom SMTP is Resend, set in Supabase. The built-in sender is rate limited and is not for real use. The Resend password stays in that Supabase form. It does not go in the repo, in chat, or in Vercel.

Small items that can ride along without changing that order: decide the separate photo-reading row when you want Admin to show it. The 20-post hand test from Phase 0 is still yours to run if you have not already. It is the quality check on the brief, and it does not need another pull request.
