# Inviting family on the real project

This is the checklist for the live site: the Vercel project and the hosted Supabase project. It is for someone who is not a developer. The live site is `https://www.madacorns.com`. Email addresses below are examples. Replace them with the real ones.

The service role key can read and change every row in the database. Never paste it into this repo or into a chat. It has exactly one home outside Supabase: the server-only Vercel variable `SUPABASE_SERVICE_ROLE_KEY`, which the AI gateway needs to check spend and write the generation log. Never give it a name that starts with `NEXT_PUBLIC_`, because those values are sent to every browser. The invite steps below use the Supabase website while you are signed in. They do not use that key.

`scripts/bootstrap-admin.mjs` and `scripts/invite.mjs` only talk to the database on your computer. They stop if the address is not `localhost` or `127.0.0.1`. There is no safe way to run them against the real project. Use the website steps below. `npx supabase db query` in the README is also only for the database on your computer.

If a SQL step says a table does not exist, the app's migrations are not on this project yet. Stop, and apply the files in `supabase/migrations` before continuing.

Use `https://www.madacorns.com` in every step. Keep the `www`.

## 1. Set the site URL in Vercel

The app builds the magic-link return address from `NEXT_PUBLIC_SITE_URL`. When that value is missing, or it is not a public `https://` address, production sign-in stops and shows "We couldn't send a sign-in link. Try again in a minute."

1. Open the Vercel project and go to Settings, then Environment Variables.
2. Add `NEXT_PUBLIC_SITE_URL` for the Production environment. The value is the public site with no path on the end, for example `https://www.madacorns.com`.
3. On the same screen, the site also needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the real project. In Supabase those are under Project Settings, then API. Copy the project URL and the anon (publishable) key.
4. Add two server-only variables for the AI gateway: `SUPABASE_SERVICE_ROLE_KEY` (the service role or secret key, from the same Supabase page) and `OPENROUTER_API_KEY` (a dedicated OpenRouter key with a low credit limit). Neither name may start with `NEXT_PUBLIC_`.
5. Save, then redeploy Production (Deployments, the menu on the latest production deployment, Redeploy). Vercel includes `NEXT_PUBLIC_` values when it builds, so saving without a redeploy leaves the live site unchanged.

Leave `NEXT_PUBLIC_SITE_URL` empty on a developer machine. Local sign-in then uses whichever of `localhost:3000` or `127.0.0.1:3000` the browser opened. That is what the Magic link sign-in check uses.

Use the family's real domain. A Vercel preview address changes on every update, so it is a poor Site URL for family.

## 2. Add the site URL and the callback address in Supabase

Supabase only sends someone back to an address on its allow list.

1. Open the Supabase dashboard and select the real project, the one the live site uses.
2. Go to Authentication, then URL Configuration.
3. Set Site URL to the same address as `NEXT_PUBLIC_SITE_URL`, for example `https://www.madacorns.com`.
4. Under Redirect URLs, add the callback address exactly: `https://www.madacorns.com/auth/callback`.
5. Save.

Add that exact callback address. A wildcard such as `https://*.vercel.app/**` is broader than this app needs.

`supabase/config.jsonc` in the repo only affects the database on your computer. It does not change the hosted project. Set the hosted Site URL on this screen. It often starts as `http://localhost:3000`, which sends the family back to their own computer.

## 3. Confirm public sign-up stays off

1. In the same real project, go to Authentication, then Sign In / Providers.
2. Turn off Allow new users to sign up. When that switch is on a different screen, it is with Authentication's general settings. [Supabase's description](https://supabase.com/docs/guides/auth/general-configuration) is the same switch: with it off, only existing users can sign in.
3. Leave the Email provider switched on. Magic links are email. Switching the Email provider off stops every sign-in link.

The sign-in page cannot create an account for a stranger. You create each invited person in the next steps, and they request a link after that. Entering an email does not look up the invite list. For every address that looks like an email, the page says a link is on its way if that address is invited. It uses that same sentence whether or not the person was invited. Supabase sends the link only when that address is already a user. An address with no user gets no mail and no account.

The local file `supabase/config.jsonc` already has `enable_signup` off. That line does not change the hosted project. Check the switch on the real project itself.

## 4. Make Dave the first app admin

Only an app admin can create workspaces from the app and change a monthly spend cap. Family members are not app admins.

1. Go to Authentication, then Users, then Add user, then Create new user.
2. Email: Dave's real email, typed in lowercase. The examples use `dave@example.com`.
3. Turn on Auto Confirm User.
4. When the form requires a password, store it in a password manager. The app signs people in with a magic link and does not ask for this password. Keep the password out of the repo, out of chat, and out of the SQL.
5. Open the SQL Editor and run the following. Replace both copies of the email, and the workspace name. Keep the email lowercase. A workspace name can be up to 80 characters. Leave single quotes out of the name.

```sql
insert into public.app_admins (user_id)
select id
from auth.users
where email = 'dave@example.com'
on conflict do nothing;

insert into public.invites (email, workspace_name, role)
values ('dave@example.com', 'Dave', 'owner')
on conflict (email) do update
set workspace_name = excluded.workspace_name,
    workspace_id = null,
    role = excluded.role;

select public.provision_invited_user(id) as workspace_id
from auth.users
where email = 'dave@example.com';
```

6. The last query should return one workspace id. An empty result means that email is not a user yet. Check Authentication, then Users, and run the SQL again with the same lowercase email.

A new workspace starts with a monthly spend cap of 0, so generation stays off until an admin raises the cap. This checklist creates the room and the invite.

## 5. Create a workspace and invite each person

Repeat this for each family member. Do not add them to `app_admins`.

1. Authentication, then Users, then Add user, then Create new user. Use their email in lowercase, turn on Auto Confirm User, and store any required password outside the repo.
2. For their own workspace, run this in the SQL Editor. Change the email and the workspace name.

```sql
insert into public.invites (email, workspace_name, role)
values ('sister@example.com', 'Sister', 'owner')
on conflict (email) do update
set workspace_name = excluded.workspace_name,
    workspace_id = null,
    role = excluded.role;

select public.provision_invited_user(id) as workspace_id
from auth.users
where email = 'sister@example.com';
```

3. To add someone to a workspace that already exists, copy its id first:

```sql
select id, name from public.workspaces order by name;
```

Then run this. Replace the email, replace the all-zero id with the id you copied, and keep the role as `member` or `owner`. Leaving the zeros in place fails, because that workspace does not exist.

```sql
insert into public.invites (email, workspace_id, role)
values ('cousin@example.com', '00000000-0000-0000-0000-000000000000', 'member')
on conflict (email) do update
set workspace_id = excluded.workspace_id,
    workspace_name = null,
    role = excluded.role;

select public.provision_invited_user(id) as workspace_id
from auth.users
where email = 'cousin@example.com';
```

4. Ask the person to open the real site (the `https://` address from step 1) and enter that same email on the sign-in page. They open the link in that same browser. The link is tied to the browser that asked for it. A link requested on a laptop and opened on a phone will not sign them in. They can request a new link in the browser they want to use.

The Invite button on Supabase's Users page sends Supabase's own invite mail. This app does not use that mail. Create the user, run the SQL, then let them request a link from the site.

## 6. If the link does not arrive, set up custom SMTP

Supabase's built-in email sender is only for trying Auth out. [Their SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp) says it sends 2 messages an hour, and only to email addresses of people who are members of the Supabase organization. Anyone else gets no mail. There is no delivery guarantee.

Custom SMTP is the fix. The live project sends mail through Resend. Enter those SMTP settings in the form below. The password stays in that form.

1. In the real project, go to Authentication, then Emails, then SMTP Settings.
2. Turn custom SMTP on and enter the host, port, username, password, and From address from that email service.
3. The SMTP password stays in that Supabase form. Keep it out of the repo, out of chat, and out of Vercel.
4. Save. Supabase's guide says a new custom sender starts at 30 messages an hour, which is enough for a few family members. Raise it later under Authentication, then Rate Limits, if you ever need more.

## 7. Troubleshooting

- **We couldn't send a sign-in link.** `NEXT_PUBLIC_SITE_URL` is missing on Production, is still `http://`, or is still a localhost address, or Production was not redeployed after you set it. It can also be Supabase refusing the email. Check steps 1 and 6.
- **The email link opens localhost.** The Supabase Site URL or `NEXT_PUBLIC_SITE_URL` is still the local address. Repeat steps 1 and 2 with the public `https://` address, then request a new link.
- **That sign-in link didn't work.** The callback address is missing from Redirect URLs, the Site URL and the Vercel address disagree (including `www`), the link was already opened, or it was opened in a different browser from the one that requested it. Request a new link in the browser they want to stay signed in on. Some mail apps open links on their own, and a link works once.
- **Check your email, including for an address that was not invited.** The sign-in page uses one sentence for every address, so it never shows who is invited. A link arrives only when that address is already a user (steps 4 and 5). An address with no user gets no email and no account. Confirm the user exists under Authentication, then Users, and that the `invites` row uses that exact lowercase email (the query at the end of this page). Run the SQL in step 5 again if the row is missing.
- **Take an invite back.** In the SQL Editor run `select public.revoke_invite('their@email.com');`. On your computer run `node scripts/revoke-invite.mjs their@email.com`. That removes the invite and the membership. It deletes the sign-in account only when that person belongs to no other workspace. Section 8 lists the messages that come back.
- **No email at all.** Check the spam folder. With the built-in sender, the address has to belong to a member of the Supabase organization, and the project only sends about 2 messages an hour. Set up custom SMTP (step 6). Wait about a minute before asking again for the same person. Supabase's rate limits default to that pause.
- **You're signed in, and you're not in a workspace yet.** The user exists, and `provision_invited_user` did not place them. Run the last `select` in step 5 again and confirm it returns a workspace id. "This email is not invited" means the `invites` row is missing or the letters do not match.
- **The SQL says permission denied, or a script prints "Refusing to use the service role".** The SQL Editor on the real project is the place to run these statements. A script pointed at the hosted database stops on purpose. Keep the service role key out of the command, the repo, and chat. Its only place in Vercel is the server-only `SUPABASE_SERVICE_ROLE_KEY` variable.
- **A stranger can create an account.** Allow new users to sign up is still on. Turn it off (step 3).

To see who is invited:

```sql
select email, workspace_id, workspace_name, role
from public.invites
order by email;
```

## 8. Take an invite back

This removes the invite. If that person already joined, it also removes them from that workspace. Their posts, pictures, logos, and the workspace spend stay. The Admin and History screens show a missing person as "Removed member".

Run this in the SQL Editor on the real project. Replace the email. Keep it lowercase.

```sql
select public.revoke_invite('sister@example.com');
```

The result is one message:

- **Invite removed. Membership removed. Sign-in account deleted.** They had joined, and they do not belong to any other workspace. They can no longer sign in at https://www.madacorns.com.
- **Invite removed. Membership removed. Sign-in account kept because this person still belongs to another workspace.** They lost this workspace only. The sign-in account stays, so they can still request a sign-in link and use the other workspace. A session they already have keeps working.
- **Invite removed. No membership to remove. Sign-in account deleted.** They had an account and had not joined a workspace.
- **Invite already gone.** Running it again does not remove anyone else. The message says whether the sign-in account is already gone or is still there because they belong to a workspace.

It will not remove the last owner of a workspace. The message is: "Can't remove the last owner of this workspace. Add another owner, then take the invite back." Nothing is changed. To continue, add another owner, then run the same statement again. This adds Dave, using the workspace id from `select id, name from public.workspaces order by name`:

```sql
insert into public.workspace_members (workspace_id, user_id, role)
select '00000000-0000-0000-0000-000000000000', id, 'owner'
from auth.users
where email = 'dave@example.com';
```

Replace the all-zero id. Leaving the zeros in place fails, because that workspace does not exist.

On your own computer, the same step is `node scripts/revoke-invite.mjs sister@example.com`. It uses the local service role and refuses any host other than localhost. It does not need a new key. Do not point it at the real project. Use the SQL Editor there. The service role key stays the server-only `SUPABASE_SERVICE_ROLE_KEY` already used by the gateway.
