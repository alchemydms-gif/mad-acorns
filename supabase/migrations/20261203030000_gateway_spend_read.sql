-- The gateway reads this month's spend with the service role. The view is
-- security_invoker, so that role needs select on the view and the tables
-- underneath it. Inserts into generations are already limited to this role.

grant select on table public.workspaces to service_role;
grant select on table public.generations to service_role;
grant select on table public.workspace_monthly_spend to service_role;
