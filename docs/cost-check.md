# Cost check

For Dave. One real post, then a look at the OpenRouter Activity page. This is the check from the build plan: the cost MadAcorns logs should be within about 5% of what OpenRouter shows for the same calls.

Do this after the database update in `supabase/migrations/20261206050000_generation_openrouter_cost.sql` has been run on the dev project. Posts made before that update have no OpenRouter id, so they cannot be matched. Make a new post.

## Before you start

1. Sign in and open the workspace you want to spend from.
2. Check the amount left this month in the top bar. The post is refused if the worst case would go over the cap. That check is unchanged.
3. Open [OpenRouter Activity](https://openrouter.ai/activity) in another tab and note the time, so the new rows are easy to spot.

## Make one post

1. New post. A short note is enough. Skip ahead if you already have a brief you trust.
2. On Check the brief, read the "Up to" line. That is a ceiling for a post that does not exist yet, not the bill.
3. Make the post. Wait until Review the draft shows the caption and the picture.
4. Do not redo anything for this check. A redo is extra calls. You can redo later; those calls show on the same History entry, each with its own id.

## Read the log

1. Open History.
2. Open the post you just made.
3. Read **Logged total**. That is the sum of the calls on this post.
4. Under Prompts sent, each call shows the model, the time in UTC, the cost, and a line that starts with **OpenRouter id** followed by `gen-...`.
5. A line that says **estimate** is not a measured charge. OpenRouter did not report a cost. The number is the amount reserved before the call, and the ceiling for that model is shown beside it. Leave estimate lines out of the comparison below.

The top bar is every paid call this month (ideas, the brief, learning a style, and this post). Do not compare that figure to the one post.

## Match OpenRouter

1. On the Activity page, find the rows from the minute you made the post.
2. Match each MadAcorns line to an Activity row by the `gen-` id. The time and the model are a backstop if an id is hard to see.
3. A normal post is one caption call per handle, plus one picture call. If a picture was declined and another model made it, the declined call is its own line when OpenRouter charged for it.
4. Write down two totals: the sum of the Logged lines that are not estimates, and the sum of the matching Activity costs.

## Within about 5%

Divide the gap by the Activity total.

- Activity $0.0400 and MadAcorns $0.0410 is a gap of $0.0010, which is 2.5%. That passes.
- The same Activity total would fail above $0.0420 or below $0.0380.
- If Activity is $0.00, MadAcorns should also be $0.00.
- Use the longer cost on each call, not the cents in the History list. Cents hide a small gap.

Estimate lines do not count. If the only lines on the post are estimates, the check is inconclusive. Use any `gen-` id on those lines to read the real Activity cost, and say what you found.

## If it is off

1. Do not make a second post to average it out.
2. Note each OpenRouter id, the logged amount, and the Activity amount.
3. Say whether the gap is on the caption, the picture, or a declined call.
4. MadAcorns stores the cost in the OpenRouter response (`usage.cost`). If that field is missing, it asks OpenRouter once for that generation's `total_cost`, which is the Activity figure. If neither comes back, the line is the estimate, labeled as such.

That is enough to tell whether the log or the lookup is the one that drifted.
