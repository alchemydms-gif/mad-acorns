# UI mocks (approved by Dave, Dec 3, 2026)

`prototype.html` is a clickable prototype of every main screen. Open it in a browser (double-click the file, or download it from GitHub and open it). The dark bar at the top jumps between screens. Each screen ends with a "Design note for the build" box. **Those notes are part of the spec.**

All names, posts, handles and numbers in the prototype are sample content. It is a single static HTML file, not app code. Don't import from it or copy its markup. Build the screens with the repo's stack (Next.js, Tailwind) to match its layout, flow and wording.

## How these mocks relate to the other docs

- They cover the UI for build-plan **Phase 2** (handles, the idea stage, the questions, the brief) and **Phase 3** (draft review, history), plus the Settings and Admin screens.
- Where the mocks and `requirements.md` or `build-plan.md` disagree about screens, flow or wording, **the mocks win**. Those docs predate Dave's review and haven't been updated yet. The main differences are listed below.
- If something can't be built as drawn, ask Dave one clear question. Don't guess.

## Key design decisions

1. **Ideas come first.** People often don't know what to post yet. The flow is:
   1. **"What's on your mind?"** An optional note, plus optional inspiration: uploaded photos or screenshots, and pasted links. Or press "I've got nothing, inspire me", which needs no input and draws on the season, upcoming dates, the handle's past posts and ideas saved earlier.
   2. **Pick an idea.** The AI suggests 5 ideas. Each one has a hook, a one-line "why", and a tag saying what it came from. Each idea offers Use this, Remix (say what to change) and More like this. There is also a box to steer the whole set and a "Show different ideas" button.
   3. **Shape the post.** Five short screens, in this order: which handles, tone, post type, look, and optional extras. The extras are goal, takeaway, must-include facts, call to action, timing, your own photo, and the number of versions. Every screen has "Suggest for me". "Skip to the brief" is always available.
   4. **Check the brief.** It is editable before anything is generated.
   5. **Review the draft.**
   6. **History.**

   This replaces the earlier 15-question set and the Quick/Full modes in `requirements.md`. **Goal and takeaway are optional, not required.**
2. **Workspace, then handles, then posts.** A workspace has social handles, for example @dave.grows on Instagram. Every post package is tagged to exactly one handle. Handles are **labels only**: no platform logins and no direct posting. On screen the word is "Workspace". "Tenant" may be used in code.
3. **Handle profiles are optional and learned.** Don't ask personal users to describe a "voice" or an audience. Each handle keeps an AI-written plain summary of its style that the user can edit. It is built from:
   - examples the user pastes, or screenshots they add ("Learn from these");
   - posts the user approves, called "kept posts".

   Audience, words to avoid, colors and logo are optional, under "More".
4. **Tone is chips, chosen per post.** Funny, Irreverent, Sarcastic, Informative, Heartfelt, Inspiring, Nostalgic, Calm, Excited and Matter-of-fact, plus custom words. Pick one or more. A handle can have an optional default tone that is pre-selected and marked "Default". There are no sliders.
5. **The user edits the brief, not the prompt.** The compiled prompt is visible read-only. The brief carries the picked idea, the inspiration used, the tone, the handles and each handle's learned style.
6. **Cost before spend.** The brief screen shows the estimated cost and who pays. The draft screen shows the cost of redoing only the image or only the caption.
7. **Who pays for AI, per workspace (Settings).** Decided 2026-12-05: deferred. This overrides the own-key form drawn on the Settings screen in `prototype.html`.
   - Every workspace stays on Dave's OpenRouter key, limited by the monthly cap Dave sets. No workspace keys are saved.
   - Settings stays a disabled "later" item. Do not build the key form.
   - Admin's "Pays" column and the workspace cards show Dave's key. The brief keeps saying the post is paid by Dave's key. A post that would go over the monthly cap is blocked.
   - Own-key options will be revisited when video arrives: a key encrypted with an environment lock key, or Supabase Vault. OpenRouter-only first. Until then, do not store a workspace API key.
8. **Nothing posts.** The user approves, then downloads the package or copies the caption. Approving makes the post a "kept post" that teaches the handle's style.
9. **Short video** is visible but disabled, with a "Later" tag.

## Technical limits to design around

- **Social links usually can't be read.** Links to Instagram, TikTok, Facebook, X and Threads normally need a login or block automated reading. Detect those links, keep them, and show a hint to add a screenshot instead. Articles and blogs can usually be fetched and summarized. When a fetch fails, say so plainly.
- **Reading images needs a vision-capable model.** Give it its own row in the model config table. Admin shows it as "Reading photos, screenshots and links".

## Data model changes these imply (for the Phase 2 task list)

- `handles` (workspace_id, platform, name). Plus a handle profile: learned summary, kept-post count, default tones, optional audience, words to avoid and look. RLS applies to both, as for every table with user data.
- A post's inspiration items (uploaded images, links, and whether each link could be read). Uploads go in Supabase Storage, scoped by workspace.
- Brief schema fields: picked idea and hook, inspiration references, handles, tones (array), and optional goal and takeaway. From 5 Dec 2026 the version body also holds angle, key message, visual concept, and the picture prompt. From 7 Dec 2026 it also holds an optional picture direction.
- Workspace billing mode and an encrypted own-key record are deferred (Dave, 2026-12-05). Every workspace uses Dave's key and the monthly cap. Revisit when video arrives.

## Decided after review

- **Admin sees spend only, never posts** (Dave, Dec 3, 2026). Admin shows each workspace's spend, cap and key type, but Dave can't open a family member's workspace or see their posts. Family members can't see each other's either. From 2026-12-05 the key type on that screen is Dave's key for every workspace (see Who pays for AI).
- **Who pays for AI** (Dave, 2026-12-05). Phase 2 task 9 is deferred. Every workspace stays on Dave's OpenRouter key and the per-workspace monthly cap. No workspace keys are saved. Settings stays a disabled "later" item. Admin's "Pays" column and workspace cards show Dave's key. Own-key options (encrypted with an environment lock key, or Supabase Vault; OpenRouter-only first) will be revisited when video arrives.
- **Creative direction and prompts** (Dave, Dec 5, 2026). These override the single "See the prompt" preview and the cost line on Check the brief where they differ.
  - The brief has three more fields the top text model fills in the same "See the brief" / "Skip to the brief" call: **Angle** (why this post works, one or two sentences), **Key message** (one sentence), and **Visual concept** (one sentence describing the picture). They are editable. Saving writes a new brief version. Older briefs that lack them open with the fields empty.
  - A caption prompt is compiled in code, one per handle, with no extra model call. It carries that platform's length and hashtag norms, the structure hook / body / payoff / call to action, the tones, the handle's learned style, words to avoid, must-includes, the angle, and the key message. One or two kept-post examples go in once those posts exist. There is no kept-post table yet, so none are included.
  - The same brief call also writes the picture prompt (subject, setting, composition, lighting, style, and any very short on-image text). The picture has one shape: the first selected platform's ratio for the post type, unless the owner picks another supported ratio on the brief. That choice is stored on the brief version. The picture prompt states that one ratio. "Make the post" stays marked Later.
  - The brief has an optional Picture direction box for the owner's own words, for example "close-up, warm evening light, no people, leave the top third empty". Up to 500 characters, with a counter. It is stored on the brief version. Older briefs that lack it open with the box empty. Saving writes a new brief version.
  - Editing the picture direction, the visual concept, the look, the key message, or the post type rewrites only the picture prompt, using the existing cheap text row (the same row as remix and more like this). The monthly cap is checked before that call. Other edits do not call a model. The rewrite treats the picture direction as the owner's priority over the model's own choices. The one picture shape line stays as it is.
  - If a picture direction is already saved when the brief is written again (Change the brief carries it over), that same brief call includes it when it writes the picture prompt.
  - Make the post writes each caption first. The first handle's caption is the source of truth for the picture. That same caption call also names any short text that must appear on the picture (or none) and the main subject. There is no extra model call, so the maximum on the brief does not change. The picture prompt that is sent is the stored picture prompt, plus a line that the words on the picture must be exactly that text (or no words) and the main subject must be that subject. If the stored prompt names different words, those words do not win. The stored picture prompt on the brief is left as it is. The prompt that was actually sent is saved with the picture.
  - With more than one handle, the first handle's caption drives the picture, the same way the picture shape follows the first handle.
  - Make the post sends the stored picture prompt, then the caption's on-image text and subject, then the one "Aspect ratio: X:Y" line. It does not call a model again to add the picture direction. The direction is already in the stored prompt.
  - Redo picture is a different take. It calls the cheap text row once (the same row as Picture direction) and shows it the picture prompt last sent for this picture, plus earlier takes of that picture when they exist. The model writes a new composition: a different camera angle or framing, setting details, lighting, and layout. The brief, the subject, the on-image text from the caption, and the owner's picture direction stay. The stored picture prompt on the brief is not replaced. The prompt that was actually sent is saved with the picture.
  - That sent prompt is the new description first, then the caption-match line, with the picture direction kept as it already sits in the description, then exactly one "Aspect ratio: X:Y" line at the end. There is never a second aspect line.
  - If that rewrite fails, or the monthly cap refuses it, Redo still runs. It sends the picture prompt it would have used, plus the line "use a noticeably different composition than before", and still one aspect line at the end.
  - When the image model accepts a seed, Redo sends a new random seed. Checked 2026-12-07 on each model's endpoint listing: GPT Image and FLUX accept a seed, and MAI does not, so a seed is sent only for GPT Image and FLUX.
  - **Change with my notes is a true edit** (Dave, Dec 7, 2026, updated the same day after a second test). This replaces a text-guided first pass. The current chosen picture and the owner's note go to an editor, so the picture stays and only the note changes. The note is at most 300 characters. The picture shape stays one "Aspect ratio: X:Y" line, sent as the API's aspect ratio, with the same per-model mapping. The monthly cap is checked before every call. The price ceiling includes the input picture as well as the new picture: the model's listed input price, plus the same 25 percent margin used for the draft picture. If that total would pass the row's ceiling or the monthly cap, the call is not sent. The charge that comes back is logged like any other call. The note is saved as "Prompt sent for the picture". The picture bytes are not saved in that log.
  - The editors are FLUX 3.1 Image and GPT Image 2.6 Sunburst. That list is one place in the code. MAI-Image 2.7 is not an editor: on the owner's test it redrew the whole scene. Taking it off the list stops edits, and edit fallbacks, from using it.
  - **Change with my notes** always starts on FLUX, whichever model made the picture. The button price is the worst case of FLUX plus one GPT Image retry, from the real ceilings (FLUX about $0.013 and GPT Image about $0.166, together about $0.179). If the editor differs from the model that made the picture on screen, the note under the box says so in the future tense, for example "This edit will use FLUX. This picture was made with GPT Image." After the edit, that version says who made it: "Edited with FLUX." or "FLUX declined this edit, so GPT Image made it."
  - If FLUX refuses or returns an error, GPT Image runs once automatically. The cap and the ceiling are checked again before that retry. Both calls are logged, including a charged refusal. The screen says "FLUX declined this edit, so GPT Image made it." There is no second retry and no extra button.
  - **Precise edit** goes straight to GPT Image, for when the layout must stay put, such as photos of people. It does not try FLUX first. Its button shows GPT Image's own ceiling, about $0.166.
  - Each edit is a new picture version on that draft. Earlier pictures stay. The draft shows "Version 2 of 3", with Back, Forward, and Use this version. The chosen version is the one shown, opened, and sent with the next edit. An edit on a post opened from History stays on that post.
  - **Test edits** (top bar, or Admin → Test picture editing) is only for the app admin. It runs FLUX and GPT Image, one call each, with fallback turned off. A refusal shows "Refused" and the provider's message, and the tile names the model that actually ran. MAI is named on the page as not an editor. Nothing is posted, and the results are not added to History.
  - Redo both writes a new caption, then a picture that follows it, and that picture is a different take too. Redo on a post opened from History stays on that post. History and the reopened draft do not show the Picture direction box on its own. The picture prompt they already show includes the direction.
  - Redoing only the caption leaves the picture and warns that the picture may no longer match. The draft offers "Redo both", which writes a new caption and then a new picture that follows it. Redoing only the picture follows the caption already on that draft. The same rules apply when a post is reopened from History: that post's own caption and brief version are used.
  - Cost is per handle. The brief's "Up to" price for making the post is versions × (handles × top text ceiling + one picture ceiling). One handle is "Up to $0.33 per version". Two handles is about $0.51 per version. "Typically about" uses the same shape: average text cost × handles + average image cost, still hidden until there are enough logged calls. The small rewrite used while editing the brief is not included in that maximum, and neither is Redo, because making the post does not rewrite. Passing the caption's on-image text and subject into the picture does not add a call. The Redo picture button adds the cheap text ceiling to the picture ceiling. Redo both adds the caption ceiling as well.
- **Reopen a post from History** (Dave, Dec 7, 2026). Each post in History has "Open in draft". That opens the draft screen for that one post: the brief version it was made from, its picture, and the exact prompt that was sent for each piece. Redo on that screen stays on that post. It does not change the post you are writing now. `/draft` with no id is still the latest post.
