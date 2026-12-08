-- Lower the handle-example-screenshots upload cap from 5 MB to 4 MB.
-- 4194304 bytes is under Vercel's request body limit of about 4.5 MB.
-- Other buckets stay as they are. Safe to run more than once.
-- Does not delete files or rows.
--
-- A screenshot already saved above 4 MB keeps its row. The size check is
-- tightened to 4 MB only when every stored size already fits. The bucket
-- cap is always 4 MB, so a new upload above that is refused either way.

update storage.buckets
set file_size_limit = 4194304
where id = 'handle-example-screenshots';

do $$
begin
  if exists (
    select 1
    from public.handle_example_screenshots
    where size_bytes > 4194304
  ) then
    execute $comment$comment on column public.handle_example_screenshots.size_bytes is 'File size in bytes. New uploads are at most 4 MB, matching the bucket. The check still allows 5 MB so a screenshot saved before that cap still fits.'$comment$;
    return;
  end if;

  alter table public.handle_example_screenshots
    drop constraint if exists handle_example_screenshots_size_check;

  alter table public.handle_example_screenshots
    add constraint handle_example_screenshots_size_check
    check (size_bytes between 1 and 4194304);

  execute $comment$comment on column public.handle_example_screenshots.size_bytes is 'File size in bytes. At most 4 MB, matching the bucket limit.'$comment$;
end
$$;
