-- =============================================================================
-- Help: problems and ideas, and questions students report (docs/help-design.md).
--
-- New here:
--
--   public.help_notes        something a person sent with Help ("The Save button
--                            does nothing"): what it's about, their words, the page
--                            and browser, maybe a picture, and what happened with it
--   public.question_notes    a question a student reported to their teacher, from a
--                            quiz, a test or practice
--   help-pictures            a private bucket: the sender puts a picture in, and only
--                            the sender and an admin can open it
--
--   send_help, my_help
--   help_inbox, help_waiting, set_help_status, undo_help_status,
--   join_help, split_help                                       (admins)
--   report_question                                             (students)
--   teacher_question_notes, dismiss_question_notes              (teachers)
--
-- Nobody reads either table directly except their own rows: an admin's list, a
-- teacher's reported questions and what a person sent all come from these
-- functions. A question's teacher comes from the student's own paper, never
-- from the page. What a teacher sends from student view is kept as theirs.
--
-- Nothing existing changes. The database can (and must) go live before the
-- code: the old code works with it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Problems and ideas
-- -----------------------------------------------------------------------------

create table public.help_notes (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles (id) on delete cascade,
  -- What they were when they sent it.
  sender_role   text not null check (sender_role in ('student', 'teacher', 'observer', 'admin')),
  -- Sent by a teacher in student view.
  student_view  boolean not null default false,
  kind          text not null check (kind in ('broken', 'confusing', 'idea')),
  body          text not null check (btrim(body) <> '' and char_length(body) <= 2000),
  page_path     text not null default '' check (char_length(page_path) <= 500),
  page_title    text not null default '' check (char_length(page_title) <= 200),
  browser       text not null default '' check (char_length(browser) <= 100),
  screen        text not null default '' check (char_length(screen) <= 40),
  picture_path  text unique check (char_length(picture_path) between 1 and 200),
  status        text not null default 'new' check (status in ('new', 'planned', 'fixed', 'wont')),
  -- A message back to the sender, and to everyone who said the same.
  reply         text not null default '' check (char_length(reply) <= 1000),
  -- When the status or the message last changed.
  changed_at    timestamptz,
  -- What Undo puts back: the status, message and time before the last change.
  undo_to       jsonb,
  -- "Same as another one": it follows that one's status and message.
  same_as       uuid references public.help_notes (id) on delete set null,
  joined_at     timestamptz,
  created_at    timestamptz not null default clock_timestamp(),
  constraint help_notes_wont_says_why check (status <> 'wont' or btrim(reply) <> ''),
  constraint help_notes_not_itself check (same_as is distinct from id)
);
create index help_notes_sender_idx on public.help_notes (sender_id, created_at desc);
create index help_notes_same_as_idx on public.help_notes (same_as) where same_as is not null;
create index help_notes_new_idx on public.help_notes (created_at desc) where status = 'new' and same_as is null;
create trigger help_notes_immutable
  before update on public.help_notes
  for each row execute function private.tg_immutable_columns('id', 'sender_id', 'sender_role', 'kind', 'body', 'picture_path', 'created_at');

alter table public.help_notes enable row level security;
create policy help_notes_select on public.help_notes for select to authenticated using (sender_id = (select auth.uid()));
revoke all on public.help_notes from public, anon, authenticated, service_role;
grant select on public.help_notes to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Pictures
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('help-pictures', 'help-pictures', false, 2097152, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

-- Up to 40 pictures in a day, each in the sender's own folder.
create function private.help_picture_upload_ok()
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select (select count(*) from storage.objects o
           where o.bucket_id = 'help-pictures' and (storage.foldername(o.name))[1] = (select auth.uid())::text
             and o.created_at > now() - interval '1 day') < 40;
$$;

-- An admin, for a picture that was sent.
create function private.help_picture_for_admin(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select private.is_admin() and exists (select 1 from public.help_notes n where n.picture_path = p_name);
$$;

-- Never sent: the page takes it away again.
create function private.help_picture_unused(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select not exists (select 1 from public.help_notes n where n.picture_path = p_name);
$$;

create policy help_pictures_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'help-pictures'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and private.help_picture_upload_ok());
create policy help_pictures_read on storage.objects for select to authenticated
  using (bucket_id = 'help-pictures'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or private.help_picture_for_admin(name)));
create policy help_pictures_remove on storage.objects for delete to authenticated
  using (bucket_id = 'help-pictures'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and private.help_picture_unused(name));

-- -----------------------------------------------------------------------------
-- 3. Sending, and what you've sent
-- -----------------------------------------------------------------------------

create function public.send_help(p_kind text, p_body text, p_page_path text, p_page_title text, p_browser text, p_screen text, p_picture_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_teacher uuid;
  v_sender  uuid;
  v_role    text;
  v_id      uuid;
begin
  if p_kind is null or p_kind not in ('broken', 'confusing', 'idea') then
    raise exception 'mastery_lab: unknown kind of message' using errcode = '22023';
  end if;
  if coalesce(btrim(p_body), '') = '' then
    raise exception 'mastery_lab: write a few words first' using errcode = '22023';
  end if;
  if char_length(btrim(p_body)) > 2000 then
    raise exception 'mastery_lab: a message can be up to 2,000 characters' using errcode = '22023';
  end if;
  if p_picture_path is not null
     and (split_part(p_picture_path, '/', 1) <> v_uid::text
          or not exists (select 1 from storage.objects o where o.bucket_id = 'help-pictures' and o.name = p_picture_path)) then
    perform private.deny();
  end if;
  -- Student view: it's from the teacher.
  select ts.teacher_id into v_teacher from public.test_students ts where ts.student_id = v_uid;
  v_sender := coalesce(v_teacher, v_uid);
  perform pg_advisory_xact_lock(hashtextextended('help:' || v_sender::text, 0));
  if (select count(*) from public.help_notes n where n.sender_id = v_sender and n.created_at > now() - interval '1 day') >= 20 then
    raise exception 'mastery_lab: that''s 20 messages today, the most in a day; try again tomorrow' using errcode = '22023';
  end if;
  v_role := case
    when private.user_has_role(v_sender, 'teacher') then 'teacher'
    when private.user_has_role(v_sender, 'admin') then 'admin'
    when private.user_has_role(v_sender, 'parent') and not private.has_any_class(v_sender) then 'observer'
    else 'student'
  end;
  insert into public.help_notes (sender_id, sender_role, student_view, kind, body, page_path, page_title, browser, screen, picture_path)
  values (v_sender, v_role, v_teacher is not null, p_kind, btrim(p_body), left(coalesce(p_page_path, ''), 500), left(coalesce(p_page_title, ''), 200),
          left(coalesce(p_browser, ''), 100), left(coalesce(p_screen, ''), 40), p_picture_path)
  returning id into v_id;
  return v_id;
end;
$$;

-- Whether a person is, or was, in a class: an observer who never was is only an observer.
create function private.has_any_class(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.class_enrollments ce where ce.student_id = p_user_id);
$$;

-- What the signed-in person has sent, newest first, with what happened: one
-- that's the same as another follows it. In student view: only what was sent there.
create function public.my_help()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_teacher uuid;
begin
  select ts.teacher_id into v_teacher from public.test_students ts where ts.student_id = v_uid;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'body', x.body, 'created_at', x.created_at,
                                        'status', x.status, 'reply', x.reply, 'changed_at', x.changed_at) order by x.created_at desc, x.id)
      from (
        select n.id, n.kind, n.body, n.created_at, coalesce(m.status, n.status) as status, coalesce(m.reply, n.reply) as reply,
               case when m.id is null then n.changed_at when m.changed_at is not null then greatest(m.changed_at, n.joined_at) end as changed_at
          from public.help_notes n
          left join public.help_notes m on m.id = n.same_as
         where n.sender_id = coalesce(v_teacher, v_uid) and (v_teacher is null or n.student_view)
         order by n.created_at desc
         limit 100) x), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. The list, for admins
-- -----------------------------------------------------------------------------

-- Everything sent, newest first, each with the others that said the same.
create function public.help_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'from', p.display_name, 'role', n.sender_role, 'student_view', n.student_view, 'kind', n.kind, 'body', n.body,
             'page_path', n.page_path, 'page_title', n.page_title, 'browser', n.browser, 'screen', n.screen, 'picture_path', n.picture_path,
             'status', n.status, 'reply', n.reply, 'changed_at', n.changed_at, 'created_at', n.created_at,
             'same', coalesce((
               select jsonb_agg(jsonb_build_object('id', o.id, 'from', op.display_name, 'role', o.sender_role, 'body', o.body, 'picture_path', o.picture_path,
                                                   'created_at', o.created_at) order by o.created_at, o.id)
                 from public.help_notes o join public.profiles op on op.id = o.sender_id
                where o.same_as = n.id), '[]'::jsonb))
             order by n.created_at desc, n.id)
      from (select * from public.help_notes x where x.same_as is null order by x.created_at desc limit 1000) n
      join public.profiles p on p.id = n.sender_id), '[]'::jsonb);
end;
$$;

-- For an admin's News: how many are new, and when the newest came.
create function public.help_waiting()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  return (select jsonb_build_object('new', count(*)::int, 'latest', max(n.created_at),
                                    'broken', (count(*) filter (where n.kind = 'broken'))::int,
                                    'confusing', (count(*) filter (where n.kind = 'confusing'))::int,
                                    'idea', (count(*) filter (where n.kind = 'idea'))::int)
            from public.help_notes n where n.status = 'new' and n.same_as is null);
end;
$$;

-- What happens next, with a message back. "Won't do" needs one.
create function public.set_help_status(p_id uuid, p_status text, p_reply text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old   public.help_notes;
  v_reply text := btrim(coalesce(p_reply, ''));
begin
  perform private.require_role('admin');
  if p_status is null or p_status not in ('new', 'planned', 'fixed', 'wont') then
    raise exception 'mastery_lab: unknown choice' using errcode = '22023';
  end if;
  if char_length(v_reply) > 1000 then
    raise exception 'mastery_lab: a message back can be up to 1,000 characters' using errcode = '22023';
  end if;
  if p_status = 'wont' and v_reply = '' then
    raise exception 'mastery_lab: say why, so they know you read it' using errcode = '22023';
  end if;
  select * into v_old from public.help_notes n where n.id = p_id and n.same_as is null for update;
  if v_old.id is null then
    perform private.deny();
  end if;
  if (v_old.status, v_old.reply) is not distinct from (p_status, v_reply) then
    return;
  end if;
  update public.help_notes n
     set status = p_status, reply = v_reply, changed_at = clock_timestamp(),
         undo_to = jsonb_build_object('status', v_old.status, 'reply', v_old.reply, 'changed_at', v_old.changed_at)
   where n.id = p_id;
end;
$$;

-- Undo: as it was before the last change. Once.
create function public.undo_help_status(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('admin');
  update public.help_notes n
     set status = n.undo_to ->> 'status', reply = n.undo_to ->> 'reply', changed_at = (n.undo_to ->> 'changed_at')::timestamptz, undo_to = null
   where n.id = p_id and n.undo_to is not null;
  if not found then
    raise exception 'mastery_lab: there''s nothing to undo' using errcode = '22023';
  end if;
end;
$$;

-- "Same as another one": p_id, and any that were the same as it, now follow
-- p_main. Returns those others, for Undo.
create function public.join_help(p_id uuid, p_main uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_with uuid[];
begin
  perform private.require_role('admin');
  -- Both rows, in one order: two admins can't join them to each other.
  perform 1 from public.help_notes n where n.id in (p_id, p_main) order by n.id for update;
  if p_id is null or p_main is null or p_id = p_main
     or (select count(*) from public.help_notes n where n.id in (p_id, p_main) and n.same_as is null) <> 2 then
    perform private.deny();
  end if;
  with moved as (
    update public.help_notes n set same_as = p_main, joined_at = clock_timestamp() where n.same_as = p_id returning n.id
  ) select coalesce(array_agg(id), '{}') into v_with from moved;
  update public.help_notes n set same_as = p_main, joined_at = clock_timestamp() where n.id = p_id;
  return v_with;
end;
$$;

-- "Not the same": on its own again, with the others p_with that came with it.
create function public.split_help(p_id uuid, p_with uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_main uuid;
begin
  perform private.require_role('admin');
  select n.same_as into v_main from public.help_notes n where n.id = p_id for update;
  if v_main is null then
    perform private.deny();
  end if;
  update public.help_notes n set same_as = null, joined_at = null where n.id = p_id;
  update public.help_notes n set same_as = p_id where n.id = any (coalesce(p_with, '{}')) and n.same_as = v_main and n.id <> p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Questions students report to their teacher
-- -----------------------------------------------------------------------------

create table public.question_notes (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null references public.profiles (id) on delete cascade,
  teacher_id    uuid not null references public.profiles (id) on delete cascade,
  class_id      uuid not null references public.classes (id) on delete cascade,
  question_id   uuid not null references public.questions (id) on delete cascade,
  -- Where: a quiz or test, or a practice.
  kind          text not null check (kind in ('test', 'practice')),
  item_id       uuid not null,
  body          text not null check (btrim(body) <> '' and char_length(body) <= 1000),
  created_at    timestamptz not null default clock_timestamp(),
  -- The teacher took it off "Needs attention".
  dismissed_at  timestamptz
);
create index question_notes_teacher_idx on public.question_notes (teacher_id, created_at desc);
create index question_notes_student_idx on public.question_notes (student_id, created_at desc);
create index question_notes_class_idx on public.question_notes (class_id);
create index question_notes_question_idx on public.question_notes (question_id);

alter table public.question_notes enable row level security;
create policy question_notes_select on public.question_notes for select to authenticated using (student_id = (select auth.uid()));
create policy leave_out_test_student on public.question_notes as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
revoke all on public.question_notes from public, anon, authenticated, service_role;
grant select on public.question_notes to authenticated;

-- A question on the student's own paper (p_kind 'test': the attempt and the
-- question), in their practice ('practice': the attempt and its card), or in
-- "Practice what you missed" ('missed': the period's assessment and its card).
create function public.report_question(p_kind text, p_work_id uuid, p_card_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('student');
  v_teacher  uuid;
  v_class    uuid;
  v_item     uuid;
  v_question uuid;
begin
  if coalesce(btrim(p_body), '') = '' then
    raise exception 'mastery_lab: write a few words first' using errcode = '22023';
  end if;
  if char_length(btrim(p_body)) > 1000 then
    raise exception 'mastery_lab: a message about a question can be up to 1,000 characters' using errcode = '22023';
  end if;
  if p_kind = 'test' then
    select at.teacher_id, at.class_id, aa.assessment_id, i.question_id into v_teacher, v_class, v_item, v_question
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
      join public.assessment_attempt_items i on i.attempt_id = at.id and i.question_id = p_card_id
     where at.id = p_work_id and at.student_id = v_uid;
  elsif p_kind = 'practice' then
    select a.teacher_id, a.class_id, a.review_id, i.question_id into v_teacher, v_class, v_item, v_question
      from public.practice_attempts at
      join public.assignments a on a.id = at.assignment_id
      join public.attempt_items i on i.attempt_id = at.id and i.id = p_card_id
     where at.id = p_work_id and at.student_id = v_uid;
  elsif p_kind = 'missed' then
    select c.teacher_id, c.class_id, aa.assessment_id, c.question_id into v_teacher, v_class, v_item, v_question
      from public.missed_practice_cards c
      join public.assessment_assignments aa on aa.id = c.assignment_id
     where c.id = p_card_id and c.assignment_id = p_work_id and c.student_id = v_uid;
  end if;
  if v_teacher is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('help:' || v_uid::text, 0));
  if (select count(*) from public.question_notes n where n.student_id = v_uid and n.created_at > now() - interval '1 day') >= 30 then
    raise exception 'mastery_lab: that''s 30 questions today, the most in a day; ask your teacher in class' using errcode = '22023';
  end if;
  insert into public.question_notes (student_id, teacher_id, class_id, question_id, kind, item_id, body)
  values (v_uid, v_teacher, v_class, v_question, case when p_kind = 'practice' then 'practice' else 'test' end, v_item, btrim(p_body));
end;
$$;

-- The teacher's reported questions of the last 60 days in their open periods,
-- one row per question, and apart those they dismissed. The Test student's
-- are left out.
create function public.teacher_question_notes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'question_id', g.question_id, 'skill_id', q.objective_id, 'prompt', q.prompt, 'kind', g.kind, 'item_id', g.item_id,
             'course_id', g.course_id, 'course', g.course, 'dismissed', g.dismissed, 'latest', g.latest, 'students', g.students, 'periods', g.periods,
             'title', case g.kind when 'test' then t.title else r.title end,
             -- Its number in the assessment, unless it was drawn from a skill.
             'number', (select ai.position from public.assessment_items ai
                         where g.kind = 'test' and ai.assessment_id = g.item_id and ai.question_id = g.question_id
                           and not exists (select 1 from public.assessment_items b
                                            where b.assessment_id = ai.assessment_id and b.kind = 'random' and b.position < ai.position)),
             'notes', g.notes) order by g.latest desc, g.question_id)
      from (
        select n.question_id, n.kind, n.item_id, co.id as course_id, co.name as course, n.dismissed_at is not null as dismissed,
               max(n.created_at) as latest, count(distinct n.student_id)::int as students,
               jsonb_agg(distinct coalesce(nullif(btrim(c.section), ''), c.name)) as periods,
               jsonb_agg(jsonb_build_object('id', n.id, 'student_id', n.student_id, 'student', p.display_name, 'class_id', c.id,
                                            'period', coalesce(nullif(btrim(c.section), ''), c.name), 'body', n.body, 'at', n.created_at)
                         order by n.created_at desc, n.id) as notes
          from public.question_notes n
          join public.classes c on c.id = n.class_id and c.archived_at is null
          join public.courses co on co.id = c.course_id
          join public.profiles p on p.id = n.student_id
         where n.teacher_id = v_uid and n.created_at > now() - interval '60 days' and not private.is_test_student(n.student_id)
         group by n.question_id, n.kind, n.item_id, co.id, n.dismissed_at is not null) g
      join public.questions q on q.id = g.question_id
      left join public.assessments t on g.kind = 'test' and t.id = g.item_id
      left join public.reviews r on g.kind = 'practice' and r.id = g.item_id), '[]'::jsonb);
end;
$$;

-- Dismiss, and Undo or "Put back" (p_dismiss false). Only the teacher's own.
create function public.dismiss_question_notes(p_ids uuid[], p_dismiss boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_ids is null or cardinality(p_ids) not between 1 and 1000 or p_dismiss is null then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  update public.question_notes n
     set dismissed_at = case when p_dismiss then clock_timestamp() end
   where n.id = any (p_ids) and n.teacher_id = v_uid and (n.dismissed_at is null) = p_dismiss;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Who may call what
-- -----------------------------------------------------------------------------

revoke all on function private.help_picture_upload_ok(), private.help_picture_for_admin(text), private.help_picture_unused(text), private.has_any_class(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.help_picture_upload_ok(), private.help_picture_for_admin(text), private.help_picture_unused(text) to authenticated;

revoke all on function
  public.send_help(text, text, text, text, text, text, text), public.my_help(), public.help_inbox(), public.help_waiting(),
  public.set_help_status(uuid, text, text), public.undo_help_status(uuid), public.join_help(uuid, uuid), public.split_help(uuid, uuid[]),
  public.report_question(text, uuid, uuid, text), public.teacher_question_notes(), public.dismiss_question_notes(uuid[], boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  public.send_help(text, text, text, text, text, text, text), public.my_help(), public.help_inbox(), public.help_waiting(),
  public.set_help_status(uuid, text, text), public.undo_help_status(uuid), public.join_help(uuid, uuid), public.split_help(uuid, uuid[]),
  public.report_question(text, uuid, uuid, text), public.teacher_question_notes(), public.dismiss_question_notes(uuid[], boolean)
  to authenticated;
