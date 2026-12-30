-- Leaving a quiz or test locks the student out until a teacher lets them back
-- in (docs/assessments-design.md, decision 3). Needs 20271214234000.
--
-- Being locked out is kept on the attempt, apart from the teacher's Pause.
-- While it's on, the database gives out no questions and takes no answers,
-- whatever the page does; the clock keeps running. Existing functions are
-- changed where they stand, and it stops if one isn't as expected.
--
-- Undo: put the earlier versions of the changed functions back, drop the new
-- ones, then the new columns, and take 'locked' and 'let_in' off the events.

create function pg_temp.change(p_function text, p_old text, p_new text, p_times integer default 1)
returns void
language plpgsql
as $$
declare
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_function;
  v_def := pg_get_functiondef(v_oid);
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then
    raise exception '% isn''t as expected: % should be there % time(s)', p_function, p_old, p_times;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. What's kept
-- ---------------------------------------------------------------------------

alter table public.assessments
  add column lock_on_leave boolean not null default true;
comment on column public.assessments.lock_on_leave is
  'A student who leaves can''t see the questions again until a teacher lets them back in. Never for a practice retake.';

alter table public.assessment_attempts
  add column locked_at     timestamptz,
  add column locked_from   timestamptz,
  add column locked_reason text,
  add column back_at       timestamptz,
  add column slip_at       timestamptz,
  add column slip_used     boolean not null default false,
  add column open_page     uuid,
  add column may_open      boolean not null default false,
  add column app_left_ids  text[] not null default '{}',
  add column quick_returns smallint not null default 0,
  add column page_asked_at timestamptz,
  add column page_asked_id uuid,
  add constraint assessment_attempts_locked check (
    (locked_at is null) = (locked_from is null) and (locked_at is null) = (locked_reason is null)
    and (locked_at is null or status = 'in_progress')
    and (back_at is null or locked_at is not null)
    and (slip_at is null or (status = 'in_progress' and locked_at is null))
    and not (may_open and locked_at is not null)),
  add constraint assessment_attempts_locked_reason check (char_length(locked_reason) <= 40);
comment on column public.assessment_attempts.locked_at is 'Locked out since then: no questions and no answers until a teacher lets them back in.';
comment on column public.assessment_attempts.locked_from is 'When they left (or, opened again, when they were last seen).';
comment on column public.assessment_attempts.back_at is 'Locked out, but back on the page and waiting since then.';
comment on column public.assessment_attempts.slip_at is 'The one 5-second return is running since then.';
comment on column public.assessment_attempts.slip_used is 'The one 5-second return has been used.';
comment on column public.assessment_attempts.open_page is 'The page that has the attempt open (a new id each time a page loads).';
comment on column public.assessment_attempts.may_open is 'Let back in: the next page to open it gets the questions.';
comment on column public.assessment_attempts.app_left_ids is 'Departures the Mac app has reported, so one sent twice counts once.';

comment on column public.assessment_attempts.quick_returns is 'Times it was closed and opened again within 5 seconds, or reloaded (3 an attempt).';
comment on column public.assessment_attempts.page_asked_at is 'When a page showing this attempt was first asked for since the last one closed.';
comment on column public.assessment_attempts.page_asked_id is 'Goes with that page: only it may take longer to load.';

create index assessment_attempts_locked_idx on public.assessment_attempts (assignment_id) where locked_at is not null;

alter table public.assessment_events drop constraint assessment_events_kind_check;
alter table public.assessment_events add constraint assessment_events_kind_check check (kind = any (array[
  'started', 'resumed', 'answered', 'left', 'returned', 'reference_opened', 'reference_closed', 'copy_blocked',
  'page_modified', 'fullscreen_unavailable', 'submitted', 'connection_lost', 'time_added', 'paused', 'unpaused',
  'reloaded', 'code_wrong', 'code_unlocked', 'locked', 'let_in', 'file_opened', 'file_closed', 'panel_esc']));

-- ---------------------------------------------------------------------------
-- 2. The switch: per quiz or test, and in the class's defaults
-- ---------------------------------------------------------------------------

select pg_temp.change('private.builtin_course_defaults', '''allow_back'', true,', '''allow_back'', true,
      ''lock_on_leave'', true,');
select pg_temp.change('private.clean_course_defaults', '''one_at_a_time'', ''allow_back'', ''full_screen''',
                      '''one_at_a_time'', ''allow_back'', ''lock_on_leave'', ''full_screen''');
select pg_temp.change('private.apply_test_defaults', 'allow_back          = (p_set ->> ''allow_back'')::boolean,',
                      'allow_back          = (p_set ->> ''allow_back'')::boolean,
         lock_on_leave       = coalesce((p_set ->> ''lock_on_leave'')::boolean, true),');
select pg_temp.change('public.save_assessment_settings', '''one_at_a_time'', ''allow_back'',
           ''calculator''', '''one_at_a_time'', ''allow_back'', ''lock_on_leave'',
           ''calculator''');
select pg_temp.change('public.save_assessment_settings',
                      'allow_back          = case when v_key = ''allow_back'' then (v_val #>> ''{}'')::boolean else t.allow_back end,',
                      'allow_back          = case when v_key = ''allow_back'' then (v_val #>> ''{}'')::boolean else t.allow_back end,
               lock_on_leave       = case when v_key = ''lock_on_leave'' then (v_val #>> ''{}'')::boolean else t.lock_on_leave end,');
select pg_temp.change('public.duplicate_assessment', 'allow_back = v_src.allow_back,', 'allow_back = v_src.allow_back,
    lock_on_leave = v_src.lock_on_leave,');

-- ---------------------------------------------------------------------------
-- 3. Leaving, coming back, and opening it again
-- ---------------------------------------------------------------------------

/* Whether leaving this attempt locks it: the switch, and never a practice retake. */
create function private.locks_on_leave(p_attempt_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select t.lock_on_leave and not at.practice
                     from public.assessment_attempts at
                     join public.assessment_assignments aa on aa.id = at.assignment_id
                     join public.assessments t on t.id = aa.assessment_id
                    where at.id = p_attempt_id), true);
$$;

/* Whether the student is locked out of an attempt that has this question. */
create function private.question_locked_out(p_question_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.assessment_attempt_items i
                  join public.assessment_attempts at on at.id = i.attempt_id
                  where i.question_id = p_question_id and i.student_id = (select auth.uid()) and at.locked_at is not null);
$$;

/* Logs one thing a student did, up to the 500 an attempt keeps. Being locked doesn't depend on it. */
create function private.log_leaving(p_at public.assessment_attempts, p_kind text, p_client_at timestamptz, p_detail jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.assessment_events ev
       where ev.attempt_id = p_at.id and ev.kind not in ('started', 'resumed', 'answered', 'submitted')) >= 500 then
    return;
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
  values (p_at.id, p_at.assignment_id, p_at.student_id, p_kind, p_client_at, p_detail);
end;
$$;

create function private.lock_out(p_attempt_id uuid, p_reason text, p_from timestamptz, p_back boolean)
returns void
language sql
set search_path = ''
as $$
  update public.assessment_attempts at
     set locked_at = now(), locked_from = least(coalesce(p_from, now()), now()), locked_reason = p_reason,
         back_at = case when p_back then now() end, slip_at = null, may_open = false
   where at.id = p_attempt_id and at.status = 'in_progress' and at.locked_at is null;
$$;

/* The 5-second return ran out (3 more seconds for the connection) and nothing came. */
create function private.settle_slip(p_attempt_id uuid, p_now boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_at     public.assessment_attempts;
  v_reason text;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.slip_at is not null
     and (p_now or at.slip_at < now() - interval '8 seconds')
   for no key update;
  if v_at.id is null then
    return;
  end if;
  select ev.detail ->> 'reason' into v_reason from public.assessment_events ev
   where ev.attempt_id = v_at.id and ev.kind = 'left' order by ev.id desc limit 1;
  v_reason := coalesce(v_reason, 'window_blur');
  perform private.lock_out(v_at.id, v_reason, v_at.slip_at, false);
  perform private.log_leaving(v_at, 'locked', null, jsonb_build_object('reason', v_reason));
end;
$$;

/*
 * What a student's page (or the Mac app through it) says about leaving, for an
 * attempt that locks. One departure is one lock, one "left" and one alert,
 * however many ways it's reported.
 */
create function private.record_leaving(p_attempt_id uuid, p_kind text, p_client_at timestamptz, p_detail jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_at     public.assessment_attempts;
  v_detail jsonb := coalesce(p_detail, '{}'::jsonb) - array['excused', 'locked', 'slip', 'waiting'];
  v_reason text := coalesce(left(nullif(btrim(p_detail ->> 'reason'), ''), 40), 'unknown');
  v_app    text := left(p_detail ->> 'app_id', 64);
  v_last   public.assessment_events;
begin
  perform private.settle_slip(p_attempt_id);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id for no key update;
  if v_at.status <> 'in_progress' or (v_at.paused_at is null and now() > v_at.deadline_at + interval '10 seconds') then
    return;
  end if;

  if p_kind = 'left' then
    if v_app is not null then
      if v_app = any (v_at.app_left_ids) then
        return;
      end if;
      update public.assessment_attempts at
         set app_left_ids = (at.app_left_ids || v_app)[greatest(1, cardinality(at.app_left_ids) - 198):] where at.id = v_at.id;
    end if;
    if v_at.locked_at is not null then
      -- The new page's opening came first, then the old page's closing: a reload.
      if v_reason = 'page_left' and v_at.locked_reason = 'opened_again' and v_at.locked_at >= now() - interval '5 seconds'
         and v_at.quick_returns < 3 then
        select * into v_last from public.assessment_events ev
         where ev.attempt_id = v_at.id and ev.kind in ('left', 'returned', 'resumed', 'reloaded', 'locked')
         order by ev.id desc limit 1;
        if v_last.kind = 'resumed' then
          perform private.log_leaving(v_at, 'left', p_client_at, v_detail);
          perform private.log_leaving(v_at, 'reloaded', null, '{}'::jsonb);
          update public.assessment_attempts at
             set locked_at = null, locked_from = null, locked_reason = null, back_at = null, quick_returns = at.quick_returns + 1
           where at.id = v_at.id;
          return;
        end if;
      end if;
      -- Still the same departure, or gone again while waiting. What the app saw earlier doesn't make them away now.
      if (v_app is null or v_detail ? 'away') and v_at.back_at is not null then
        update public.assessment_attempts at set back_at = null where at.id = v_at.id;
      end if;
      return;
    end if;
    -- During a teacher's pause the questions are covered: only closing the page counts.
    if v_at.paused_at is not null and v_reason <> 'page_left' then
      return;
    end if;
    if v_at.slip_at is not null then
      if v_app is null and v_reason in ('window_blur', 'fullscreen_exit') then
        return;
      end if;
      -- It wasn't a slip: they really left. The app's own word for it doesn't use up the one return.
      perform private.lock_out(v_at.id, v_reason, v_at.slip_at, false);
      if v_app is not null then
        update public.assessment_attempts at set slip_used = false where at.id = v_at.id;
      end if;
      perform private.log_leaving(v_at, 'locked', p_client_at, v_detail || jsonb_build_object('reason', v_reason));
      return;
    end if;
    if v_app is null and v_reason in ('window_blur', 'fullscreen_exit') and not v_at.slip_used then
      update public.assessment_attempts at set slip_at = now(), slip_used = true where at.id = v_at.id;
      perform private.log_leaving(v_at, 'left', p_client_at, v_detail || '{"slip": true}'::jsonb);
      return;
    end if;
    perform private.lock_out(v_at.id, v_reason, now(), false);
    perform private.log_leaving(v_at, 'left', p_client_at, v_detail || jsonb_build_object('reason', v_reason, 'locked', true));
    return;
  end if;

  if p_kind = 'not_back' then
    perform private.settle_slip(v_at.id, true);
    return;
  end if;

  if p_kind = 'returned' then
    if v_at.slip_at is not null then
      update public.assessment_attempts at set slip_at = null where at.id = v_at.id;
      perform private.log_leaving(v_at, 'returned', p_client_at, v_detail);
    elsif v_at.locked_at is not null then
      if v_at.back_at is null then
        update public.assessment_attempts at set back_at = now() where at.id = v_at.id;
        select * into v_last from public.assessment_events ev
         where ev.attempt_id = v_at.id and ev.kind in ('left', 'returned', 'resumed', 'reloaded', 'locked')
         order by ev.id desc limit 1;
        if v_last.kind in ('left', 'locked') then
          perform private.log_leaving(v_at, 'returned', p_client_at, v_detail || '{"waiting": true}'::jsonb);
        end if;
      end if;
    elsif v_at.paused_at is null then
      perform private.log_leaving(v_at, 'returned', p_client_at, v_detail);
    end if;
    return;
  end if;

  if v_at.locked_at is null and v_at.paused_at is null then
    perform private.log_leaving(v_at, p_kind, p_client_at, v_detail);
  end if;
end;
$$;

/*
 * Whether the page opening the attempt now is the one that just closed it,
 * back within 5 seconds: the last thing that happened is the closing. The page
 * that was asked for first after that (p_asked: what assessment_page_asked gave
 * it) counts from then, while its code loads (up to 15 seconds).
 */
create function private.back_at_once(p_at public.assessment_attempts, p_asked uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select l.kind = 'left' and l.detail ->> 'reason' = 'page_left'
           and (l.occurred_at >= now() - interval '5 seconds'
                or (p_asked = p_at.page_asked_id
                    and p_at.page_asked_at between l.occurred_at - interval '2 seconds' and l.occurred_at + interval '5 seconds'
                    and p_at.page_asked_at >= now() - interval '15 seconds'))
      from public.assessment_events l
     where l.attempt_id = p_at.id and l.kind in ('left', 'returned', 'resumed', 'reloaded')
     order by l.id desc limit 1), false);
$$;

/*
 * Opens an attempt that's in progress, for one page (p_page: its own id, new
 * each time a page loads). The page that has it open may ask again. Any other
 * page has opened it again, which locks it, unless it's back within 5 seconds
 * (a reload; 3 times an attempt) or the teacher has just let them back in.
 */
create function private.open_attempt(p_attempt_id uuid, p_page uuid, p_asked uuid default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_at     public.assessment_attempts;
  v_reload boolean;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id for no key update;
  if v_at.status <> 'in_progress' then
    return private.attempt_state(v_at.id, false);
  end if;
  if p_page is not null and p_page = v_at.open_page then
    if v_at.locked_at is not null and v_at.back_at is null then
      update public.assessment_attempts at set back_at = now() where at.id = v_at.id;
    elsif v_at.may_open then
      update public.assessment_attempts at set may_open = false where at.id = v_at.id;
    end if;
    return private.attempt_state(v_at.id, true);
  end if;

  perform private.settle_slip(v_at.id, true);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  v_reload := private.back_at_once(v_at, p_asked) and (v_at.quick_returns < 3 or not private.locks_on_leave(v_at.id));
  if v_reload and (v_at.locked_at is null or v_at.locked_reason = 'page_left') then
    update public.assessment_attempts at
       set locked_at = null, locked_from = null, locked_reason = null, back_at = null, may_open = false, open_page = p_page,
           quick_returns = at.quick_returns + 1
     where at.id = v_at.id;
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
    values (v_at.id, v_at.assignment_id, v_at.student_id, 'reloaded');
  elsif v_at.locked_at is not null then
    update public.assessment_attempts at set back_at = coalesce(at.back_at, now()), open_page = p_page where at.id = v_at.id;
    if v_at.back_at is null then
      insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
      values (v_at.id, v_at.assignment_id, v_at.student_id, 'resumed', '{"locked": true}');
    end if;
  elsif not private.locks_on_leave(v_at.id) then
    update public.assessment_attempts at set may_open = false, open_page = p_page where at.id = v_at.id;
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
    values (v_at.id, v_at.assignment_id, v_at.student_id, 'resumed');
  elsif v_at.may_open or (v_at.open_page is null and p_page is not null) then
    -- Let back in; or started before pages had an id, so this is the first to have one.
    update public.assessment_attempts at set may_open = false, open_page = p_page where at.id = v_at.id;
  else
    perform private.lock_out(v_at.id, 'opened_again', v_at.last_seen_at, true);
    update public.assessment_attempts at set open_page = p_page where at.id = v_at.id;
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
    values (v_at.id, v_at.assignment_id, v_at.student_id, 'resumed', '{"locked": true}');
  end if;
  return private.attempt_state(v_at.id, true);
end;
$$;

revoke all on function private.locks_on_leave(uuid), private.question_locked_out(uuid),
  private.log_leaving(public.assessment_attempts, text, timestamptz, jsonb), private.lock_out(uuid, text, timestamptz, boolean),
  private.settle_slip(uuid, boolean), private.record_leaving(uuid, text, timestamptz, jsonb), private.open_attempt(uuid, uuid, uuid),
  private.back_at_once(public.assessment_attempts, uuid)
  from public, anon, authenticated;

/* The student's page opens their attempt in progress. It never starts one. */
create function public.open_assessment_attempt(p_attempt_id uuid, p_page uuid, p_asked uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null or p_page is null or not private.is_given(v_at.assignment_id, v_uid) then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_at.assignment_id || ':' || v_uid, 0));
  perform private.close_expired_assessment_attempts(v_at.assignment_id);
  return private.open_attempt(v_at.id, p_page, p_asked);
end;
$$;
revoke all on function public.open_assessment_attempt(uuid, uuid, uuid) from public, anon;
grant execute on function public.open_assessment_attempt(uuid, uuid, uuid) to authenticated;

/*
 * The student's page has been asked for (its code may still take a while to
 * load, on a slow connection). Only the first since the last page closed
 * counts, so asking over and over holds nothing open. Gives that page its id;
 * null for any later one.
 */
create function public.assessment_page_asked(p_attempt_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_id  uuid;
begin
  update public.assessment_attempts at
     set page_asked_at = now(), page_asked_id = gen_random_uuid()
   where at.id = p_attempt_id and at.student_id = v_uid and at.status = 'in_progress'
     and not exists (select 1 from public.assessment_events l
                      where l.id = (select max(x.id) from public.assessment_events x
                                     where x.attempt_id = at.id and x.kind in ('left', 'returned', 'resumed', 'reloaded', 'let_in'))
                        and l.kind = 'left' and l.detail ->> 'reason' = 'page_left'
                        and at.page_asked_at >= l.occurred_at - interval '2 seconds')
  returning at.page_asked_id into v_id;
  return v_id;
end;
$$;
revoke all on function public.assessment_page_asked(uuid) from public, anon;
grant execute on function public.assessment_page_asked(uuid) to authenticated;

-- start_assessment_attempt also takes the page's id.
do $$
declare
  v_def text := pg_get_functiondef('public.start_assessment_attempt(uuid, text)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def, 'p_access_code text DEFAULT NULL::text)', 'p_access_code text DEFAULT NULL::text, p_page uuid DEFAULT NULL::uuid)');
  v_new := regexp_replace(v_new, '    -- A reload \(section 11\).*?return private\.attempt_state\(v_at\.id, true\);', '    return private.open_attempt(v_at.id, p_page);');
  v_new := replace(v_new, 'deadline_at, time_multiplier, practice)', 'deadline_at, time_multiplier, practice, open_page)');
  v_new := replace(v_new, 'v_mult, v_practice)', 'v_mult, v_practice, p_page)');
  if v_new !~ 'p_page uuid DEFAULT' or v_new !~ 'private\.open_attempt' or v_new ~ 'assessment_reload_left'
     or v_new !~ 'practice, open_page\)' or v_new !~ 'v_practice, p_page\)' then
    raise exception 'start_assessment_attempt isn''t as expected';
  end if;
  drop function public.start_assessment_attempt(uuid, text);
  execute v_new;
end;
$$;
revoke all on function public.start_assessment_attempt(uuid, text, uuid) from public, anon;
grant execute on function public.start_assessment_attempt(uuid, text, uuid) to authenticated;

select pg_temp.change('public.record_assessment_event', '''page_modified'', ''fullscreen_unavailable'')',
                      '''page_modified'', ''fullscreen_unavailable'', ''not_back'', ''file_opened'', ''file_closed'', ''panel_esc'')');
select pg_temp.change('public.record_assessment_event', '  if v_at.status <> ''in_progress'' or v_at.paused_at is not null',
'  if v_at.locked_at is not null or private.locks_on_leave(v_at.id) then
    perform private.record_leaving(v_at.id, p_kind, p_client_at, p_detail);
    return;
  end if;
  if p_kind = ''not_back'' then
    return;
  end if;
  if v_at.status <> ''in_progress'' or v_at.paused_at is not null');

-- A return within the one 5 seconds (and 3 for the connection) isn't counted;
-- a departure that locked is, however soon they were back.
-- A reload has been timed already, from when its page was asked for.
select pg_temp.change('private.tg_assessment_events_excuse', '<= interval ''5 seconds''',
                      '<= make_interval(secs => case when new.kind = ''reloaded'' then 60 when v_left.detail ? ''slip'' then 8 else 5 end)');
select pg_temp.change('private.tg_assessment_events_excuse', 'l.kind in (''left'', ''returned'', ''reloaded'')',
                      'l.kind in (''left'', ''returned'', ''reloaded'', ''locked'')');
select pg_temp.change('private.assessment_left_excusable', 'l.kind = ''left'' and l.detail->>''reason'' = ''fullscreen_exit''',
                      'l.kind = ''left'' and l.detail->>''reason'' = ''fullscreen_exit'' and not l.detail ? ''locked''');
select pg_temp.change('private.assessment_left_excusable', '  select exists (',
                      '  select exists (select 1 from public.assessment_events l where l.id = p_left_id and l.kind = ''left'' and l.detail->>''slip'' = ''true'')
      or exists (');

-- ---------------------------------------------------------------------------
-- 4. No questions and no answers while locked out
-- ---------------------------------------------------------------------------

/* How many questions have an answer saved. */
create function private.answers_saved(p_attempt_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select count(*) from public.assessment_answers an
   where an.attempt_id = p_attempt_id
     and (an.choice_id is not null or an.typed_answer is not null or an.choice_ids is not null
          or an.blank_answers is not null or an.given is not null);
$$;
revoke all on function private.answers_saved(uuid) from public, anon, authenticated;

select pg_temp.change('private.attempt_state', 'p_with_paper and at.status = ''in_progress'' then',
                      'p_with_paper and at.status = ''in_progress'' and at.locked_at is null then');
select pg_temp.change('private.attempt_state', '''practice'', at.practice)',
                      '''practice'', at.practice,
           ''lock_on_leave'', t.lock_on_leave and not at.practice,
           ''locked_at'', at.locked_at,
           ''slip_used'', at.slip_used,
           ''questions'', (select count(*) from public.assessment_attempt_items i where i.attempt_id = at.id),
           ''answered'', private.answers_saved(at.id))');
select pg_temp.change('private.can_see_question_picture', 'and not private.questions_put_away(at.assignment_id)',
                      'and not private.questions_put_away(at.assignment_id) and not private.question_locked_out(p_question_id)');
select pg_temp.change('private.can_read_question_passage', 'and not private.questions_put_away(at.assignment_id)',
                      'and not private.questions_put_away(at.assignment_id) and not private.question_locked_out(p_question_id)');

-- An answer given just before leaving may still be on its way: 10 seconds, as at the deadline.
-- One held up for longer may only fill a question with no answer saved, never replace one. It's marked
-- as late in the log, and the teacher sees that beside the answer.
select pg_temp.change('private.save_assessment_row', '  if v_at.status = ''in_progress'' and now() > v_at.deadline_at',
'  if v_at.status = ''in_progress'' and v_at.locked_at < now() - interval ''10 seconds'' and now() <= v_at.deadline_at + interval ''10 seconds''
     and (p_client_at is null or p_client_at > v_at.locked_at or p_client_at < v_at.started_at
          or exists (select 1 from public.assessment_answers an where an.attempt_id = v_at.id and an.question_id = p_question_id
                      and (an.choice_id is not null or an.typed_answer is not null or an.choice_ids is not null
                           or an.blank_answers is not null or an.given is not null))) then
    return jsonb_build_object(''saved'', false, ''server_now'', now(), ''deadline_at'', v_at.deadline_at, ''status'', v_at.status,
                              ''locked_at'', v_at.locked_at);
  end if;
  if v_at.status = ''in_progress'' and now() > v_at.deadline_at');
select pg_temp.change('private.save_assessment_row', '  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;', '  if exists (select 1 from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid) then
    perform private.settle_slip(p_attempt_id);
  end if;
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;');
select pg_temp.change('private.save_assessment_row', '  insert into public.assessment_answers (', '  perform set_config(''stemwise.given_before_lock'', v_at.id::text, true);
  insert into public.assessment_answers (');
select pg_temp.change('private.save_assessment_row', '  if (p_choice_id, p_typed, v_unit, v_ids, v_blanks, v_given) is distinct', '  perform set_config(''stemwise.given_before_lock'', '''', true);

  if (p_choice_id, p_typed, v_unit, v_ids, v_blanks, v_given) is distinct');
select pg_temp.change('private.save_assessment_row', 'jsonb_build_object(''question_id'', p_question_id,',
                      'case when v_at.locked_at < now() - interval ''10 seconds'' then ''{"held_up": true}''::jsonb else ''{}''::jsonb end || jsonb_build_object(''question_id'', p_question_id,');
select pg_temp.change('private.save_file_answer', 'case when v_saved ? ''paused_at''',
                      'case when v_saved ? ''locked_at'' then ''your teacher needs to let you back in first'' when v_saved ? ''paused_at''');
select pg_temp.change('private.tg_assessment_answers_frozen', '  if TG_OP = ''UPDATE'' and (new.attempt_id',
'  if exists (select 1 from public.assessment_attempts at
              where at.id = new.attempt_id and at.locked_at < now() - interval ''10 seconds'')
     and current_setting(''stemwise.given_before_lock'', true) is distinct from new.attempt_id::text then
    raise exception ''mastery_lab: your teacher needs to let you back in first'' using errcode = ''23514'';
  end if;
  if TG_OP = ''UPDATE'' and (new.attempt_id');
select pg_temp.change('public.assessment_reached', 'or v_at.paused_at is not null then', 'or v_at.paused_at is not null or v_at.locked_at is not null then');

-- Locked out, they can't submit; once the time is up, what's saved goes in as it does for everyone.
select pg_temp.change('public.submit_assessment_attempt', '  if v_at.status = ''in_progress'' and v_at.paused_at is null then',
                      '  if v_at.status = ''in_progress'' and v_at.paused_at is null and (v_at.locked_at is null or now() >= v_at.deadline_at) then');
select pg_temp.change('public.submit_assessment_attempt', 'case when now() > v_at.deadline_at + interval ''10 seconds'' then',
                      'case when v_at.locked_at is not null or now() > v_at.deadline_at + interval ''10 seconds'' then');
select pg_temp.change('private.grade_assessment_attempt', '         paused_at = null
', '         paused_at = null,
         locked_at = null, locked_from = null, locked_reason = null, back_at = null, slip_at = null, may_open = false
');

select pg_temp.change('public.assessment_heartbeat', '  if v_at.status = ''in_progress'' and (v_at.paused_at',
'  perform private.settle_slip(v_at.id);
  select * into v_at from public.assessment_attempts at where at.id = v_at.id;
  if v_at.status = ''in_progress'' and (v_at.paused_at');
select pg_temp.change('public.assessment_heartbeat', '''paused_at'', v_at.paused_at);', '''paused_at'', v_at.paused_at, ''locked_at'', v_at.locked_at, ''back_at'', v_at.back_at,
                            ''answered'', private.answers_saved(v_at.id));');

-- The student's own page hears at once that it's locked, or that they're back in.
select pg_temp.change('private.tg_assessment_attempts_student_live', '''paused_at'', new.paused_at,', '''paused_at'', new.paused_at, ''locked_at'', new.locked_at,');
drop trigger assessment_attempts_student_live on public.assessment_attempts;
create trigger assessment_attempts_student_live after update on public.assessment_attempts
  for each row when (old.paused_at is distinct from new.paused_at or old.deadline_at is distinct from new.deadline_at
                     or old.status is distinct from new.status or old.locked_at is distinct from new.locked_at)
  execute function private.tg_assessment_attempts_student_live();

-- ---------------------------------------------------------------------------
-- 5. The teacher: who's waiting, and letting them back in
-- ---------------------------------------------------------------------------

create function private.tg_assessment_attempts_locked_live()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.send_assessment_live(new.assignment_id, jsonb_build_object(
    'attempt_id', new.id, 'student_id', new.student_id, 'kind', 'lock', 'locked_at', new.locked_at,
    'locked_from', new.locked_from, 'reason', new.locked_reason, 'back_at', new.back_at, 'at', now()));
  return null;
end;
$$;
revoke all on function private.tg_assessment_attempts_locked_live() from public, anon, authenticated;
create trigger assessment_attempts_locked_live after update on public.assessment_attempts
  for each row when (old.locked_at is distinct from new.locked_at or old.back_at is distinct from new.back_at)
  execute function private.tg_assessment_attempts_locked_live();

select pg_temp.change('private.tg_assessment_events_live', '''by'', new.detail->>''by'',',
                      '''by'', new.detail->>''by'', ''by_id'', new.detail->>''staff_id'',
    ''locked'', new.detail ? ''locked'', ''waiting'', new.detail ? ''waiting'', ''slip'', new.detail ? ''slip'',');

select pg_temp.change('public.get_assessment_live', '    perform private.close_expired_assessment_attempts(v_aa);',
'    perform private.close_expired_assessment_attempts(v_aa);
    perform private.settle_slip(at.id) from public.assessment_attempts at where at.assignment_id = v_aa and at.slip_at is not null;');
select pg_temp.change('public.get_assessment_live', '    ''server_now'', now(),', '    ''server_now'', now(),
    ''me'', (select auth.uid()),');
select pg_temp.change('public.get_assessment_live', '''paused_at'', at.paused_at,', '''paused_at'', at.paused_at,
                   ''locked_at'', at.locked_at,
                   ''locked_from'', at.locked_from,
                   ''locked_reason'', at.locked_reason,
                   ''back_at'', at.back_at,');
select pg_temp.change('public.get_assessment_live', 'r.kind in (''returned'', ''reloaded'')', 'r.kind in (''returned'', ''reloaded'', ''let_in'')');
select pg_temp.change('public.get_assessment_live', '''by'', ev.detail->>''by'', ''at''', '''by'', ev.detail->>''by'', ''by_id'', ev.detail->>''staff_id'',
                                          ''locked'', ev.detail ? ''locked'', ''waiting'', ev.detail ? ''waiting'', ''slip'', ev.detail ? ''slip'',
                                          ''back_after'', (select extract(epoch from x.occurred_at - ev.occurred_at) from public.assessment_events x
                                                          where x.excuses_event_id = ev.id), ''at''');
select pg_temp.change('public.get_assessment_live', '''code_wrong'', ''code_unlocked'')', '''code_wrong'', ''code_unlocked'', ''locked'', ''let_in'', ''file_opened'', ''panel_esc'')');

/* Lets students back in: those of them who are locked out and back on the page. Their clock never stopped. */
create function public.let_students_back_in(p_attempt_ids uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('grade', jsonb_build_array(p_attempt_ids));
  v_id  uuid;
  v_at  public.assessment_attempts;
  v_in  uuid[] := '{}';
begin
  if p_attempt_ids is null or cardinality(p_attempt_ids) not between 1 and 500 or array_position(p_attempt_ids, null) is not null then
    raise exception 'mastery_lab: choose the students to let back in' using errcode = '22023';
  end if;
  for v_id in select distinct x from unnest(p_attempt_ids) x order by x loop
    v_at := private.lock_teacher_attempt(v_id, v_uid);
    continue when v_at.status <> 'in_progress' or v_at.locked_at is null or v_at.back_at is null;
    update public.assessment_attempts at
       set locked_at = null, locked_from = null, locked_reason = null, back_at = null, may_open = true
     where at.id = v_at.id;
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
    values (v_at.id, v_at.assignment_id, v_at.student_id, 'let_in',
            jsonb_build_object('by', 'teacher', 'teacher_id', v_uid, 'staff_id', (select auth.uid())));
    v_in := v_in || v_at.id;
  end loop;
  return v_in;
end;
$$;
revoke all on function public.let_students_back_in(uuid[]) from public, anon;
grant execute on function public.let_students_back_in(uuid[]) to authenticated;

/* Everyone waiting to get back in, in the caller's own classes and those they help with (for Home). Never the Test student. */
create function public.students_waiting_to_get_in()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('teacher');
  return jsonb_build_object('server_now', now(), 'students', coalesce((
    select jsonb_agg(jsonb_build_object(
             'attempt_id', at.id, 'name', p.display_name, 'assessment_id', t.id, 'title', t.title, 'kind', t.kind, 'course_id', c.course_id,
             'reason', at.locked_reason, 'left_at', at.locked_from, 'back_at', at.back_at,
             'deadline_at', at.deadline_at, 'paused_at', at.paused_at) order by t.title, t.id, at.back_at, at.id)
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id
      join public.classes c on c.id = at.class_id
      join public.class_enrollments e on e.class_id = at.class_id and e.student_id = at.student_id and e.status = 'active'
      join public.profiles p on p.id = at.student_id
     where at.locked_at is not null and at.back_at is not null and at.status = 'in_progress'
       and (at.paused_at is not null or at.deadline_at > now())
       and private.may_see_class(at.class_id)
       and not private.is_test_student(at.student_id)), '[]'::jsonb));
end;
$$;
revoke all on function public.students_waiting_to_get_in() from public, anon;
grant execute on function public.students_waiting_to_get_in() to authenticated;

drop function pg_temp.change(text, text, text, integer);
