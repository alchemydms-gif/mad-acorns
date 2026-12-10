# AI Social Post Generator: Product Requirements (v1)

Dec 2, 2026 · Dave

> Exported from the Claude Doc at https://claude.ai/artifact/TQDur5ayGt6YZhDJef2xtG on 2026-12-02. The doc is the living version; this file is a snapshot for coding agents.

## Summary

The product is a guided "brief builder": it interviews the user about a post, turns the answers into a structured creative brief, compiles model-specific prompts from that brief, routes each asset (copy, image, video, audio) to the best-fit model, and returns a ready-to-post package per platform. The value is not the generation itself, which any model already does, but the interview, the routing, and the consistency it enforces across posts.

**Working assumptions (please confirm or correct):**

- **Who it's for (confirmed).** Personal use for Dave, plus separate workspaces for a few family members. Not sold or offered to outside users. That means invite-only accounts, a brand profile, social accounts and spend cap per workspace, and no billing or public sign-up.
- **General-purpose.** Not tied to Sharecare or AskMD. Any brand, cause, or personal account.
- **Platforms.** Instagram, TikTok, YouTube Shorts, Facebook, X, Threads, Pinterest, Bluesky in scope. LinkedIn supported but low priority.
- **Human in the loop.** Nothing publishes without the user approving it. Auto-posting is opt-in per account.

**Goals**

1. Go from "I have an idea" to a platform-ready post in under 10 minutes (target, not measured).
2. Produce on-brand output without the user writing prompts.
3. Pick the right model per asset so the user doesn't have to track a fast-moving tool market.
4. Learn from results: posts that perform well feed back into future suggestions.

**Non-goals for v1**

- Social listening, community management, or reply handling.
- Paid ad buying and targeting (ad creative export is fine).
- Training custom models.

## User flow

The creative brief is the product's core object: every prompt is compiled from it, and every fix goes back through it rather than through hand-edited prompts.

### Recorded 5 December 2026

Dave decided the brief grows three editable fields the model fills in the same brief call: angle (why the post works), key message (one sentence), and visual concept (one sentence for the picture). A plain-code compiler writes one caption prompt per handle. The same brief call writes the picture prompt; a later edit that changes the picture rewrites only that prompt with the cheap text model. Older briefs without the new fields still open. Captions are priced one per handle: versions × (handles × top text ceiling + one image ceiling). The interview table below is the earlier draft. Where it disagrees with this paragraph or with `docs/mocks/README.md`, those later decisions win.

Recorded 7 December 2026. A post in History can be opened again on the draft screen. That screen uses the brief version the post was made from, and shows the prompt that was sent for each piece. Redoing a piece stays on that post and does not change the post currently being written. `/draft` with no id is still the latest post.

Recorded 7 December 2026. Logos are a workspace library, not a file on each handle. This is split into three steps so the data does not have to be rebuilt. **8a** stores the library and each handle's usual logo. A logo has a name, a main PNG, and optional light and dark PNGs. PNG and SVG uploads are allowed; an SVG is turned into a PNG on the server and the SVG is not kept. Files live in a private bucket and are shown with a short-lived link. A handle may have no logo. When it has one, the handle stores the starting corner (bottom right), size (about 12% of the picture width), and gap (about 3% of the width). Deleting a logo clears that choice on any handle using it, and deletes the files. **8b** draws the logo onto the finished picture in code and never sends it to the AI. Each picture version keeps a clean copy and a finished copy in the private picture bucket. The draft, History, and downloads use the finished copy. Edits and alt text use the clean copy. The prompt leaves each logo corner clear. Light or dark follows how light that spot is. Up to four logos, one per corner. A post with several handles starts from the first handle's logo, and a change is saved as that handle's new usual logo. A single version that would disappear is used as-is, with a small note and no background box. The brief can pick the logos. "Use exactly as-is" on a post photo is on, and that photo can be saved into the library. If the drawing fails, the clean picture stays and Add logo again tries once more at no cost. **8c** lets someone drag each logo and resize it on the draft, with a finger or a mouse. Saving redraws from the clean copy in code, at no model cost and without using the monthly cap, and stores that picture version's box as fractions of the picture. Other versions stay as they are. Reset to corner returns to the starting corner. Light or dark is chosen again for the new spot. 8a does not draw the logo yet.

Recorded 7 December 2026, and updated the same day after a second test. Changing a picture with the owner's notes is a true edit. The current chosen picture and a note of at most 300 characters go to an editor. The editors are FLUX 3.1 Image and GPT Image 2.6 Sunburst. MAI-Image 2.7 is not an editor, because it redrew the whole scene, and no edit path may call it. Change with my notes always starts on FLUX, even when GPT Image or MAI made the picture. If that editor is not the one that made the picture on screen, the note under the box says so before the click, for example "This edit will use FLUX. This picture was made with GPT Image." If FLUX refuses or errors, GPT Image runs once automatically, the cap and the ceiling are checked before that retry, both calls are logged, and that version says "FLUX declined this edit, so GPT Image made it." A version FLUX did make says "Edited with FLUX." There is no further retry. Precise edit goes straight to GPT Image and does not try FLUX first. The notes button shows the worst case of both ceilings. The precise button shows GPT Image's own ceiling. The picture shape stays one aspect-ratio line. Each edit is a new picture version; earlier versions stay selectable, and the chosen one is the one shown and opened. An edit on a post opened from History stays on that post. Test edits runs only FLUX and GPT Image, with fallback off, and a refusal shows "Refused" plus the provider message on that model's tile.

*User flow: interview to publish. One editable brief drives every asset; nothing posts without approval.*

```mermaid
flowchart LR
    Idea[Idea or topic] --> Interview[Guided interview] --> Brief[[Creative brief]] --> Compiler[Prompt compiler]
    Compiler --> Router{{"Model router: picks a model per asset by quality, cost and format"}}
    Router --> Copy["Copy (LLM)"] & Images[Images] & Video[Video] & Audio[Voice and music]
    Copy & Images & Video & Audio --> Assemble["Assemble a package per platform: sizes, captions, cover, alt text"]
    Assemble --> Review[Review and edit] --> Approve[[Approve]] --> Publish[Schedule, publish] --> Learn["Track results (feeds concept ranking)"]
    Review -. "not right? edit the brief and regenerate" .-> Brief
```

The user can also regenerate a single asset (for example just the cover image) without touching the rest. A "quick post" mode skips straight from idea to a 3-question interview for low-stakes text posts.

## Guided question set

The interview is adaptive: about 6 questions for a quick post, up to 15 for a campaign piece. Each answer is a chip or short text, with a "suggest for me" option on every question so the user is never stuck. Answers saved once (brand, audience, voice) are pre-filled and never asked again.

| # | Question | Answer type | Why it matters to the prompt |
| --- | --- | --- | --- |
| 1 | What's the goal of this post? | Pick one: awareness, engagement, traffic, sales/signup, community, thought leadership, fun | Sets hook style, CTA, and length |
| 2 | Which account or brand is this for? | Saved profile | Pulls voice, colors, logo, banned words |
| 3 | Where will it run? | Multi-select platforms | Drives format, aspect ratio, length limits |
| 4 | What's the one thing you want people to take away? | Short text | Core message; everything else serves it |
| 5 | Who is it for? | Saved audience or short text | Vocabulary, references, tone |
| 6 | What kind of post? | Pick from post types (next section) | Chooses the template and media mix |
| 7 | What creative concept? | Pick, or "give me 3 ideas" | Chooses the angle and hook |
| 8 | Tone? | Sliders: serious to playful, plain to bold | Copy and visual style |
| 9 | Visual style? | Photo-real, illustration, 3D, UGC-style, minimal type, brand template | Picks image or video model and style prompt |
| 10 | Any assets to use? | Upload photos, product shots, logo, clips | Reference images for consistency; real footage beats generated |
| 11 | Must-include facts, offer, link, or hashtags? | Short text | Prevents the model inventing details |
| 12 | Anything to avoid? | Short text plus saved rules | Negative prompt and compliance |
| 13 | Call to action? | Pick or write | Closing line, button text |
| 14 | Timing or context? | Date, event, trend, season | Topical hooks; scheduling |
| 15 | How many variations? | 1 to 5 | Cost control and A/B testing |

**Design notes**

- Questions 2, 5, 8 and 12 come from a saved brand profile after first use, so a repeat user answers about 5 questions.
- "Give me 3 ideas" at question 7 is likely the most-used button. Idea generation is where an LLM adds the most value, so it deserves its own step, not a hidden default.
- The user can see and edit the compiled brief before anything is generated. This is the cheapest place to catch a wrong assumption.

## Post types and creative concepts

Post types define *what* the post is; creative concepts define *the angle*. Keeping them separate means any type can be paired with any concept, which is where variety comes from. Each type maps to a default media mix the router uses.

| Post type | Default media | Notes |
| --- | --- | --- |
| Short-form video (Reels, TikTok, Shorts) | Video 9:16, 7 to 45 s, captions, music | Highest reach on most platforms today; also the hardest to generate well |
| Carousel / slideshow | 3 to 10 images 4:5, text on slides | Strong for saves and education; needs reliable text rendering |
| Single image | 1 image 4:5 or 1:1, caption | Fastest to produce |
| Text post / thread | Text only, optional image | X, Threads, Bluesky |
| Quote or stat card | Templated image | Better from a design template than a generative model |
| Story | 9:16 image or short video, sticker prompts | Ephemeral; poll and question stickers are manual |
| Talking head / avatar | Avatar or voice-over video | Raises disclosure and authenticity questions |
| Meme | Image with caption | Trend-dependent; risky with copyrighted templates |
| Pin | 2:3 image, keyword-rich description | Pinterest is search-driven, not feed-driven |
| Announcement / promo | Image or video plus offer | Needs exact facts, dates, links |
| Long-form video teaser | 16:9 clip plus thumbnail | YouTube |

**Creative concept library (starter set)**

- **Educational:** how-to, myth vs fact, "3 things I wish I knew", explainer, tip of the day
- **Story-driven:** before and after, behind the scenes, day in the life, origin story, customer story
- **Engagement:** question or poll, hot take, this-or-that, fill in the blank, challenge
- **Social proof:** testimonial, results, milestone, user-generated content repost
- **Trend-based:** trending audio or format, seasonal or holiday, news reaction
- **Entertainment:** meme, skit, POV, relatable humor
- **Offer:** launch, limited-time deal, giveaway, waitlist

Each concept should carry a hook formula, a structure (for example hook, problem, payoff, CTA) and an example, so the prompt builder can use it directly. The library should be editable and should rank concepts by past performance once analytics are connected.

## Media formats by platform

One brief should produce a package per platform, not one asset reused everywhere. The spec table below is from general knowledge, not checked against each platform's current docs (medium confidence); limits change often, so the product should store them as editable config, not hard-code them.

| Platform | Primary formats | Aspect ratios | Text limits (approx.) | Priority |
| --- | --- | --- | --- | --- |
| Instagram | Reels, carousel, single image, Stories | 9:16, 4:5, 1:1 | 2,200-char caption, \~30 hashtags max | High |
| TikTok | Video, photo carousel | 9:16 | Long captions allowed; first line matters | High |
| YouTube Shorts | Vertical video up to 3 min | 9:16 | Title \~100 chars | High |
| Facebook | Reels, image, link post | 9:16, 4:5, 1:1 | Long text allowed | Medium |
| X | Text, image, short video | 16:9 or 1:1, by post type | 280 chars free tier | Medium |
| Threads | Text, image, carousel | 4:5, 1:1 | 500 chars | Medium |
| Pinterest | Pins, video pins | 2:3 | Title 100, description 500 | Medium |
| Bluesky | Text, image, short video | Flexible | 300 chars | Low |
| LinkedIn | Text, document carousel, image, video | 1:1, 4:5 | 3,000 chars | Low (per Dave) |

One post has one picture. Its shape is the first selected platform's ratio for that post type. On X, a single image, a text post, or a pin is 16:9, and a carousel, a quote or stat card, a story, or a meme is 1:1. The brief shows that shape, and the owner can pick another supported ratio. The choice is saved on the brief. An older brief with no saved shape uses the first platform's ratio for the post type.

**Asset types the generator must produce:** caption and hashtags, on-image text, still images, multi-slide carousels, short video with captions burned in or as a file, voice-over, background music, thumbnail or cover frame, and alt text for accessibility.

## Best generation tools by medium (as of Dec 2026)

The main finding is that the leader changes every 2 to 4 months in images and video, so the router should treat models as swappable config, ideally behind an aggregator (fal, Replicate, or similar), and re-rank quarterly. The picks below come from independent roundups updated Sept to Nov 2026, not vendor docs or my own tests. Several model versions are newer than my training data, so I can't vouch for them beyond those sources.

### Using OpenRouter as the model layer

Yes, Dave's OpenRouter account should be the default route for text, images and most video. OpenRouter now offers video as well as text and images, so a separate media aggregator is only needed for a few gaps (high confidence on coverage as of Dec 2026, from OpenRouter's own pages).

**Why it helps**

- **One key, one bill, one API pattern.** It covers the LLMs, image models (GPT Image 2.6, Nano Banana 2.1, Seedream 5.5, FLUX 3 Klein, Recraft) and video models (Veo 3.1 Fast and Lite, Seedance 2.x, Wan 3.0, Gemini Omni, Grok Imagine). Video jobs are asynchronous: submit, check status, download.
- **Cheap testing.** Swapping a model means changing a model ID in config, so running the same brief through three image models costs cents and no code.
- **Family workspaces map neatly.** The Standard plan includes 5 workspaces, each with its own keys, limits and activity, and every key can carry its own credit cap. That covers per-person budgets without building billing.
- **Cost.** A 5.5% fee on credit purchases ($0.80 minimum, per OpenRouter's blog). Model usage is billed at each provider's list price. With your own provider keys (BYOK), the first $25,000 a month of usage is fee-free. At family scale the fee is likely a few dollars a month (estimate).

**Gaps (go direct, or use fal or Replicate)**

- **Midjourney and Ideogram** aren't listed. Midjourney had no official API anyway.
- **Kling** appeared in a Sept 2026 OpenRouter pricing write-up but not in the Dec top-10 video list. Confirm before relying on it.
- **Voice-over and music:** not confirmed on OpenRouter. Plan on ElevenLabs direct.
- **Captions, resizing, stitching and templated cards** aren't model jobs; they stay in the app.

**Weaknesses to accept**

- One more dependency: an OpenRouter outage or policy change hits every asset type at once.
- Brand-new models sometimes reach the vendor's own API first (my guess, based on past launches).
- Model-specific options such as reference images or edit masks may not be exposed identically across models (guess; test in Phase 0).
- Mitigation: keep a thin adapter in the app so any single model can be pointed at a direct API without touching the rest.

Sources: [OpenRouter video models, Dec 2026](https://openrouter.ai/collections/video-models), [OpenRouter image models, Dec 2026](https://openrouter.ai/collections/image-models), [OpenRouter pricing](https://openrouter.ai/pricing), [OpenRouter platform fee post, updated June 2026](https://openrouter.ai/blog/announcements/simplifying-our-platform-fee/), [Stack Futures, OpenRouter video pricing, Sept 2026](https://stackfutures.com/blog/openrouter-image-to-video-pricing-veo-seedance-kling-grok-2026/).

| Asset | Default pick | Alternates | Approx. cost | Confidence |
| --- | --- | --- | --- | --- |
| Ideas, brief, captions, hooks, hashtags | A frontier LLM: Claude, GPT or Gemini (top tier for ideas, small tier for variations) | Any of the three; pick on voice quality in a side-by-side test | Cents per post | High: all three are strong; the choice is taste and price |
| Images with text (carousels, promos) | GPT Image 2.6 | Seedream 5.5, Qwen-Image 3.0 Pro for dense text | \~$0.04 per image | Medium: one source, Nov 2026 |
| Photoreal / product images | Nano Banana 2.1 (Google) | FLUX 3 Image | $0.03 to $0.11 by resolution | Medium |
| Editing a user's own photo | MAI Image 2.7 or Ideogram 4.6 | Nano Banana 2.1 | \~$0.035 to $0.22 | Medium |
| Cheap drafts / thumbnails | FLUX 3 Klein | MAI Image 2.7 Flash | \~$0.01 | Medium |
| Stylized art | Midjourney V8.x | GPT Image 2.6 | Subscription | High on quality; Midjourney had no official API in mid-2026, so it can't be automated cleanly |
| Vector, icons, logos | Recraft V4.1 Vector | n/a | \~$0.08 | Medium |
| Short video with sound | Gemini Omni Flash or Veo 3.1 (Google) | Kling 3.0 (best for multi-person dialogue), Wan 3.0 | \~$0.10 to $0.40 per second | Medium: Sept 2026 leaderboard snapshot |
| Budget video | MiniMax H3 | LTX-2.5 Fast (also open-weight) | \~$0.04 to $0.09 per second | Medium |
| Voice-over | ElevenLabs | OpenAI or Google text-to-speech | Cents per clip | High that it's a leader; not re-checked for Dec 2026 |
| Music | Licensed stock library, or platform audio added at upload | AI music (Suno, Udio, ElevenLabs Music) | Varies | Medium; licensing terms are the real constraint |
| Templated cards (quotes, stats, branded slides) | Rendering engine with brand templates (Canva API, Bannerbear, Placid, or our own HTML-to-image) | Generative image with text | Low | High that templates beat generation for exact, on-brand text |

**Notes and cautions**

- **Sora 2:** one source says OpenAI shut down Sora 2 on Sept 24, 2026. I could not confirm this from a second source. Either way, don't build on it.
- **Video is the weakest link.** At \~$0.10 to $0.40 per second, a 30-second Reel costs roughly $3 to $12 per take, and you'll often need 2 to 4 takes. Clips are typically 8 to 15 seconds, so longer videos must be stitched, which adds continuity problems. For many post types, real footage plus AI editing (captions, cuts, b-roll) will beat fully generated video.
- **Disclosure:** TikTok, Meta and YouTube require or apply labels for realistic AI content. The product should set the platform's AI-content flag automatically (high confidence the rules exist; exact rules not re-checked).

Sources: [Teamday image model rankings, updated Nov 28 2026](https://www.teamday.ai/blog/best-ai-image-models-2026), [FrankX image generators, June 2026](https://www.frankx.ai/blog/best-ai-image-generators-2026), [Tech Insider video generators, Oct 2026](https://tech-insider.org/best-ai-video-generator-2026/), [LTX video APIs, Nov 2026](https://ltx.io/blog/best-video-generation-apis).

## Technical integrations

The recommendation for v1 is to buy every integration except the interview, brief and router, which are the product. Concretely: OpenRouter as the single model layer, ElevenLabs for voice, one unified posting API, and standard cloud storage.

| Layer | What it does | v1 recommendation | Why / trade-off |
| --- | --- | --- | --- |
| Interview and brief | Questions, brief object, prompt compiler | Build | This is the differentiator |
| Text generation | Ideas, copy, prompt writing, quality checks | Claude, GPT or Gemini through OpenRouter | The LLM also writes the image and video prompts, so its quality matters most |
| Image and video generation | Calls the chosen model | OpenRouter (Dave's existing account) for image and most video; fal or Replicate only to fill gaps | One key, one bill, one API shape; swapping a model is a config change. 5.5% fee on credit purchases, usage at provider list price |
| Voice and music | Voice-over, background tracks | ElevenLabs; licensed music library | Music rights are the risk, not the tech |
| Templates and assembly | Branded cards, burned-in captions, resizing, stitching clips | Template renderer plus a video toolkit (for example FFmpeg-based) | Exact text and logos are deterministic; don't leave them to a model |
| Publishing and scheduling | Posts to each platform | Unified API: Ayrshare (from $149/mo), Buffer API, or Zernio (from \~$19/mo, pricing varies by source) | Native APIs each need app review and ongoing maintenance. X charges per post since Feb 2026 (about $0.015 text, $0.20 with a link, per Buffer) |
| Analytics | Pulls reach, saves, watch time | Same unified API if it offers analytics (Ayrshare does; Buffer's API does not, per Buffer) | Needed for the "learn from results" loop |
| Storage | Brand kits, uploads, generated assets, briefs | Object storage (S3, R2 or GCS) plus a Postgres database | Keep every prompt and model version with each asset for audit and re-use |
| Accounts and auth | Login; OAuth to social accounts | Off-the-shelf auth; the posting API handles social OAuth | Needed for family workspaces; keep each person's data and social logins separate |
| Optional inputs | Trend and idea sources | Google Trends, platform trending pages, RSS | Low priority; trend data APIs are limited and often scraped |

**Constraints worth knowing up front** (from general knowledge, medium confidence; check current developer docs before building):

- TikTok's posting API has required an app audit, and unaudited apps could only post privately.
- Instagram publishing through the API requires a Business or Creator account linked to a Facebook Page.
- Each platform enforces its own rate limits, file sizes and video length caps, which the assembler must respect.

Sources: [Buffer, best social media APIs, May 2026](https://buffer.com/resources/best-social-media-apis/), [Ayrshare, posting API comparison, updated Sept 2026](https://www.ayrshare.com/blog/best-social-media-posting-and-scheduling-apis/) (both are vendors comparing themselves).

## Requirements, phasing and risks

**Core requirements (v1 must-haves)**

- [ ] Saved brand profile: voice, audience, colors, fonts, logo, banned words, example posts
- [ ] Adaptive interview with "suggest for me" and "give me 3 ideas" on every step
- [ ] Editable creative brief shown before any generation
- [ ] Prompt compiler that writes model-specific prompts from the brief
- [ ] Router with a configurable model table (asset type, quality tier, cost cap)
- [ ] Per-platform package: sized assets, caption, hashtags, alt text, AI-content flag
- [ ] Regenerate one asset without redoing the rest. Redoing only the caption warns that the picture may no longer match and offers Redo both: a new caption, then a new picture aligned to it. Redoing only the picture aligns it to the caption on screen and asks for a different take: a new composition, keeping the same subject, on-image text, picture direction, and the one aspect-ratio line. Redo both's picture is a different take too. The brief's stored picture prompt is left as it is. Changing the picture with the owner's notes is a true edit of the current picture, not a new picture written from a rewritten prompt. The owner test page for that edit is in place. The draft-screen control comes next.
- [ ] Spend cap per post and per month, shown before generating video
- [ ] Approve, then export or schedule; no auto-publish by default
- [ ] Library of every post with its brief, prompts, model versions and results
- [x] In-app How-to for signed-in family members, with phone screenshots of the real screens. Regenerate them with `npm run howto:screenshots`. The live site is [www.madacorns.com](https://www.madacorns.com).

**Phasing (proposed)**

1. **Phase 0, 1 to 2 weeks: prove the brief.** Run the question set and prompt templates by hand in an LLM chat for 20 real posts. If the briefs don't beat Dave's own prompting, stop and rethink before building.
2. **Phase 1: text and images.** Interview, brief, copy, single images, carousels, templated cards, export to download. No publishing yet.
3. **Phase 2: publishing and analytics.** Unified posting API, scheduling, results pulled back in.
4. **Phase 3: video and audio.** Short video, voice-over, music, stitching. Most expensive and least reliable, so it comes last.
5. **Phase 4, family workspaces:** invite family members, each with their own brand profile, connected social accounts and monthly spend cap. No billing or public sign-up.

**Risks and weaknesses**

- **Interview fatigue.** Fifteen questions is a form, not a shortcut. If repeat users answer more than about 5, they'll go back to typing a prompt. Saved profiles and smart defaults are essential, not polish.
- **Crowded market.** Tools like Canva, Buffer, Hootsuite, Predis.ai and Ocoya already offer AI post generation (high confidence they exist; I haven't reviewed their Dec 2026 features). Since this won't be sold, a moat doesn't matter. The real question is whether building beats subscribing to one of them, and Phase 0 should answer it.
- **Model churn.** Rankings move every few months; hard-coding a model guarantees decay.
- **Video cost and quality.** See the tools section: a few dollars to over $10 per finished clip, with frequent re-takes.
- **Rights and disclosure.** Likeness, trademark, and music rights, plus platform AI-labeling rules. Generated content can also resemble existing works. Decided 7 Dec 2026: a photo used to keep someone's likeness requires a checkbox that the owner has that person's OK. One such photo per post. Kids are allowed once the box is checked. The picture model is the Admin Best / Standard switch (GPT Image or MAI). Gemini is not used for reference photos. Using a logo exactly as-is is on (8b). That photo is drawn onto the finished picture and is not sent to a model. It does not count as the one Keep likeness photo. The logo library itself is stored in 8a.
- **Platform API risk.** Posting APIs change terms and prices (X moved to pay-per-request in 2026).

**Alternatives worth considering**

- **Lightest option:** a saved LLM project or skill holding the brand profile, question set and prompt templates, with manual handoff to image and video tools. Days to set up, no code, and it tests the core idea.
- **Middle option:** build on a no-code automation tool (for example n8n or Make) chaining the LLM, an aggregator and a posting API.
- **Full build:** what this doc describes. Worth it only if Phase 0 shows the brief clearly improves output and Dave posts often enough to justify it.

## Use my photo as the picture

Approved plan for the picture source. The default stays **Make an AI picture**, which is today's post. **Use my photo** uses a new upload or an existing reference photo as the picture itself.

- The photo is shrunk and converted on the device (long side at most 1600 pixels, JPEG). The untouched original is kept, up to 25 MB. A file over that limit is refused with a plain message. For a reference photo that is already stored, that stored file is the original.
- Text on the picture is drawn by the app, never by the AI. On the draft, Add text puts one or more lines on the picture. Each line has the words, one of five fonts shipped with the app (Atkinson Hyperlegible, Libre Baskerville, Oswald, Handlee, and Playfair Display, all SIL Open Font License), a color, and an optional outline. Drag moves a line. A corner handle resizes it, with a mouse or a finger. The words are drawn onto the finished picture only. The clean picture stays without text or a logo. Adding or moving text does not call a model. When a post has this text, every picture prompt says "no words or lettering on the image". A post without that text keeps the prompts it has today.
- Text and logo positions are fractions of the picture, so they carry over to a new version (Redo picture, an edit, or the chosen version) unless the person moves them.
- Crop, rotate (quarter turns only), and brightness are done in code, never by a model, so they are free and do not change the caption. On a draft whose picture is an uploaded photo, Adjust photo offers Free, Square 1:1, Portrait 4:5, Story 9:16, and Landscape 16:9, with a crop box that moves and resizes by finger or mouse. Rotate is left or right by 90 degrees. Brightness is one slider from about -50% to +50%, with its own reset. Reset adjustments returns to the untouched upload. The original file stays as it was. The settings (crop as fractions of the oriented, rotated photo, the quarter turn, and brightness) are stored on that picture version. The clean JPEG is rendered on the server from the original plus those settings, EXIF orientation included, long side at most 1600 pixels. The finished copy is that clean JPEG plus the app-drawn text (and any logo) on top. Text positions stay fractions of the adjusted image, so they sit in the same relative place after a crop or a turn. The same settings are copied onto a new picture version the way text is, and a caption redo leaves them in place. The live preview is drawn in the browser. The file saved on the server is what downloads and Copy use. The live site is [www.madacorns.com](https://www.madacorns.com).
- Parts A through F are built. Part F edits the photo with AI, then can go back to the original photo. The live site is [www.madacorns.com](https://www.madacorns.com).
- An AI edit gets the clean adjusted photo: crop, turn, and brightness already applied, and no app-drawn text or logo. The app draws the text and logo back on top, in the same places. The caption stays as it is. Alt text follows an AI picture: after the edit, one short sentence is written from the new picture and stored on that version. If that call fails, the previous alt text stays and the draft says it may be out of date.
- Change with my notes and Precise edit use the same editors, prices, cost lines, spend locks (`reserve_spend`, `settle_spend`, `release_spend`), monthly cap, and automatic retry as they do for an AI picture. Each edit is a new picture version. The uploaded original file is never changed or deleted. Redo picture stays off. Redo both still rewrites the caption only, so neither replaces the photo with a picture made from the brief.
- Back to my original photo is always on the draft once an AI-edited version exists. It selects the original photo version again. That costs nothing and does not call a model. The saved crop, turn, and brightness stay, and so do the text and logo.
- A photo post does not call the picture model when the post is first made, and it does not reserve or charge a picture cost for that first picture. The photo is version 1 (`source = user_photo`).
- The caption and its hashtags are written by the standard text model, which looks at the shrunk JPEG together with the brief. The model id stays in the model config table. The 25 MB original is not sent. Alt text is one short sentence written from that same photo, the same way alt text is rewritten when an AI picture changes.
- Those are paid text calls. Each is reserved before it runs, settled to the real cost after, and released when nothing was charged. The cost is recorded, counted toward the monthly cap, and shown the same way a caption cost is shown. If the vision call fails, the draft is left as it was and the page says to try again. An AI picture does not make this call.
- **Start from my photo** is a third start on New post, next to Show me ideas and I've got nothing. Upload a photo (or pick one already stored), add an optional one-line note of at most 200 characters, pick one or more handles, and make the post. It skips the idea pitch and the shaping questions. The photo is the picture, so no picture model runs. For each handle, the caption, hashtags, and alt text are written from the photo, the note, and that handle's voice, on the same vision path as Use my photo. The cost line is the caption ceiling, "Up to $0.05 per version" for one handle. Redo caption works. Text on the picture, downloads, and the rest of a photo post work the same way.
- **Photo fit.** When Use my photo is chosen at the end of an idea (Inspire me, Show me ideas, or any picked idea), that same vision caption call also says whether the photo fits the idea. The field is `photo_fits_idea`, true or false. There is no second model call. The instruction is lenient: false only when the photo clearly has nothing to do with the idea, such as a football tailgate idea and a photo of a cat on a couch. Loosely related, partly related, mood-related, and ambiguous photos are true. A missing field, a messy value, or a failed call counts as a fit, and the draft is never blocked. A clear mismatch shows "Your photo doesn't match this idea. Write from the photo instead?" with two buttons. **Write from the photo** keeps the same photo and handles, prefills the one-line note with the idea title (editable, 200 characters), and rewrites the caption, hashtags, and alt text from the photo, the note, and each handle's voice. The cost line is the usual caption ceiling, "Up to $0.05 per version" for one handle, reserved, settled, and released like any caption. **Keep my idea** dismisses the warning and leaves the caption already written, at no extra cost. Either choice hides the warning for that draft. Later caption redos after Write from the photo use the photo, the note, and the handle voice. Start from my photo does not ask, because there is no separate idea. No new column: the judgment sits on the caption's call list, and the choice sits on the draft's call list. The live site is [www.madacorns.com](https://www.madacorns.com).
- The number under a caption is the length of the text that gets posted on that platform. That is the caption, plus the hashtags when the platform posts them with the caption. YouTube Shorts posts the title only, so hashtags are left out. Alt text, the photo brief, and the hidden picture fields (on-image text and subject) are not counted. The same rule is used for a photo post and an ordinary post. Copy caption copies that same text.

## How-to tab

Recorded 10 December 2026. Done. Every signed-in member has **How-to** in the header. The page is one phone-friendly list, with an anchor for each topic. The pictures are practice screenshots in `public/how-to/`. Regenerate them with `npm run howto:screenshots` while local Supabase is running. That command uses the test stand-ins, so it does not call OpenRouter and does not spend money. The practice AI picture is a CC0 photo of empty picnic tables. Credit is in `tests/fixtures/howto-picnic.md`. The live site is [www.madacorns.com](https://www.madacorns.com).

Recorded 10 December 2026. The Getting started topic says that words and photos are sent to AI services, and to upload photos of people only when they are OK with that. The picture topic names the **Keep likeness (people)** choice and the tick **I have this person's OK to use their photo**.

**Open questions for Dave**

- [ ] Answered: personal use plus family workspaces; not for sale.
- [ ] Which 2 or 3 platforms matter most to start?
- [ ] Roughly how many posts a week, and what monthly spend on generation feels reasonable?
- [ ] Do you mostly have your own photos and footage, or do you need everything generated?
- [ ] Should it ever auto-publish, or always wait for your approval?
- [ ] Is there a brand or account in mind to pilot it on?
