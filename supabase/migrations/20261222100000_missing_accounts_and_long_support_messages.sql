-- Two small gaps from the 22 Dec 2026 security audit.
--
-- SEC-18: changing the status, plan or role of an account that does not exist
-- updated nothing and still wrote a line to the audit log as if it had. It now
-- fails with NO_SUCH_ACCOUNT, and nothing is logged.
--
-- SEC-23: a support message had no length limit, so one account could store
-- text of any size. 10,000 characters is about four pages.
--
-- Bodies otherwise unchanged from production. `create or replace` keeps each
-- function's grants.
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
  perform public.admin_log(p_actor, 'set_status', 'teacher', p_teacher::text,
    jsonb_build_object('from', v_old, 'to', p_status, 'reason', p_reason));
end; $function$;

create or replace function public.admin_set_plan(p_actor uuid, p_teacher uuid, p_plan text, p_reason text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_old text;
begin
  if not public.is_admin(p_actor) then raise exception 'NOT_ADMIN'; end if;
  select plan_id into v_old from public.subscriptions where teacher_id = p_teacher;
  if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
  update public.subscriptions set plan_id = p_plan, updated_at = now() where teacher_id = p_teacher;
  perform public.admin_log(p_actor, 'set_plan', 'teacher', p_teacher::text,
    jsonb_build_object('from', v_old, 'to', p_plan, 'reason', p_reason));
end; $function$;

create or replace function public.admin_set_admin(p_actor uuid, p_teacher uuid, p_is_admin boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin(p_actor) then raise exception 'NOT_ADMIN'; end if;
  if p_teacher = p_actor and not p_is_admin then raise exception 'CANNOT_DEMOTE_SELF'; end if;
  update public.profiles set is_admin = p_is_admin, updated_at = now() where id = p_teacher;
  if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
  perform public.admin_log(p_actor, case when p_is_admin then 'grant_admin' else 'revoke_admin' end,
    'teacher', p_teacher::text, null);
end; $function$;

create or replace function public.admin_set_app_manager(p_actor uuid, p_teacher uuid, p_value boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_app_manager(p_actor) then raise exception 'NOT_APP_MANAGER'; end if;
  update public.profiles set is_app_manager = p_value where id = p_teacher;
  if not found then raise exception 'NO_SUCH_ACCOUNT'; end if;
  perform public.admin_log(p_actor, 'set_app_manager', 'teacher', p_teacher::text, jsonb_build_object('to', p_value));
end; $function$;

create or replace function public.open_support_ticket(p_subject text, p_body text, p_category text default null, p_priority text default 'normal')
returns table(id uuid, ticket_ref text) language plpgsql security definer set search_path to 'public' as $function$
declare
  v_id uuid;
  v_ref text;
  v_subject text := trim(coalesce(p_subject, ''));
  v_body text := trim(coalesce(p_body, ''));
  v_priority text := case when p_priority in ('low','normal','high') then p_priority else 'normal' end;
begin
  if auth.uid() is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '28000';
  end if;
  if not public.can_open_support_ticket() then
    raise exception 'NOT_ELIGIBLE' using errcode = '42501';
  end if;
  if char_length(v_subject) < 1 or char_length(v_subject) > 200 then
    raise exception 'INVALID_SUBJECT' using errcode = '22023';
  end if;
  if char_length(v_body) < 1 then
    raise exception 'INVALID_BODY' using errcode = '22023';
  end if;
  if char_length(v_body) > 10000 then
    raise exception 'BODY_TOO_LONG' using errcode = '22023';
  end if;
  if char_length(coalesce(p_category, '')) > 100 then
    raise exception 'INVALID_CATEGORY' using errcode = '22023';
  end if;

  insert into public.support_tickets (teacher_id, subject, category, priority, body)
  values (auth.uid(), v_subject, nullif(trim(coalesce(p_category, '')), ''), v_priority, v_body)
  returning support_tickets.id, support_tickets.ticket_ref into v_id, v_ref;

  insert into public.support_messages (ticket_id, teacher_id, author, body)
  values (v_id, auth.uid(), 'teacher', v_body);

  return query select v_id, v_ref;
end;
$function$;

create or replace function public.reply_support_ticket(p_ticket uuid, p_body text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare
  v_teacher uuid;
  v_status text;
  v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '28000';
  end if;
  select teacher_id, status into v_teacher, v_status
    from public.support_tickets where id = p_ticket;
  if v_teacher is null or v_teacher <> auth.uid() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_status = 'closed' then
    raise exception 'TICKET_CLOSED' using errcode = '55000';
  end if;
  if char_length(v_body) < 1 then
    raise exception 'INVALID_BODY' using errcode = '22023';
  end if;
  if char_length(v_body) > 10000 then
    raise exception 'BODY_TOO_LONG' using errcode = '22023';
  end if;

  insert into public.support_messages (ticket_id, teacher_id, author, body)
  values (p_ticket, auth.uid(), 'teacher', v_body);

  update public.support_tickets
     set status = case when status in ('resolved','ai_answered') then 'open' else status end
   where id = p_ticket;
end;
$function$;
