-- Sign-in used to ask email_is_invited before sending a magic link.
-- That function was granted to anon and authenticated, so the public site key
-- could ask yes or no for any email.
-- Sign-in now asks Supabase Auth to email a link, and only an account the
-- invite steps already created can receive one. Nothing else calls this function.
-- The service role can read public.invites directly, so the function is removed
-- rather than left for that role.
-- Safe to run more than once. Does not remove rows.

do $$
begin
  if to_regprocedure('public.email_is_invited(text)') is not null then
    revoke all on function public.email_is_invited(text) from public, anon, authenticated;
    drop function public.email_is_invited(text);
  end if;
end
$$;
