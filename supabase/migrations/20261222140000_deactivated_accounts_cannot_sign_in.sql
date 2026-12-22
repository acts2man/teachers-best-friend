-- SEC-14: "Deactivated" now shuts the account out. It used to stop AI scans and
-- nothing else: the person could sign in and carry on.
--
-- It uses the sign-in service's own switch (auth.users.banned_until) and ends
-- every open session. A page that is already open keeps a pass for up to an
-- hour; it cannot be renewed. Any other status after it lets the person back in.
-- Nothing of theirs is deleted. "Suspended" is unchanged.
--
-- Body otherwise unchanged from 20261222100000. `create or replace` keeps the
-- grants (server role only).
set lock_timeout = '5s';

create or replace function public.admin_set_status(p_actor uuid, p_teacher uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_old text;
begin
  if not public.is_admin(p_actor) then raise exception 'NOT_ADMIN'; end if;
  if p_teacher = p_actor and p_status <> 'active' then raise exception 'CANNOT_SUSPEND_SELF'; end if;
  select status into v_old from public.profiles where id = p_teacher;
  if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
  update public.profiles set status = p_status, status_reason = p_reason, updated_at = now() where id = p_teacher;
  if p_status = 'deactivated' then
    update auth.users set banned_until = now() + interval '100 years' where id = p_teacher;
    delete from auth.sessions where user_id = p_teacher;
  elsif v_old = 'deactivated' then
    -- Only our own block is lifted, never one set by hand in Supabase.
    update auth.users set banned_until = null where id = p_teacher;
  end if;
  perform public.admin_log(p_actor, 'set_status', 'teacher', p_teacher::text,
    jsonb_build_object('from', v_old, 'to', p_status, 'reason', p_reason));
end; $function$;

-- Anyone deactivated before today (nobody on production when this was written).
update auth.users u set banned_until = now() + interval '100 years'
  from public.profiles p where p.id = u.id and p.status = 'deactivated' and u.banned_until is null;
delete from auth.sessions s using public.profiles p where p.id = s.user_id and p.status = 'deactivated';
