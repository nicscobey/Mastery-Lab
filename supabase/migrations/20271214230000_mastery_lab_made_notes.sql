-- Notes made in STEMwise (docs/made-notes-design.md; docs/review/made-notes.md).
--
-- The same notes as before (`unit_notes` of kind 'notes', `note_parts`,
-- `note_gives`, `note_videos`), whose slides, handout and answer key are made
-- here instead of being files. Their three rows in `note_parts` have the
-- provider 'made' and no file, so who can open what, giving, copying a class,
-- the study list and an observer's view all work as they do for files.
--
-- What's in them is `note_slides`, one row a slide, in order. Only the class's
-- teachers read that table: it has the words behind the blanks, the answers
-- and the teaching notes. A student or an observer gets a page only from
-- read_made_notes, which gives the handout with the words taken out, and the
-- words only to someone who has the answer key.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

alter table public.note_parts drop constraint note_parts_source;
alter table public.note_parts add constraint note_parts_source check (
  (file_id is not null and provider is null and google_id is null and sharing is null and not school)
  or (file_id is null and google_id is not null and provider is not null
      and ((provider in ('docs', 'slides') and google_id ~ '^[de]:[A-Za-z0-9_-]{10,120}$')
           or (provider = 'drive' and google_id ~ '^[A-Za-z0-9_-]{10,120}$')))
  or (file_id is null and google_id is null and provider is not null and provider = 'made' and sharing is null and not school)
);

create table public.note_slides (
  id          uuid primary key default gen_random_uuid(),
  note_id     uuid not null references public.unit_notes (id) on delete cascade,
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  position    integer not null,
  -- notes: words, pictures, tables; question: asked in class, its answer covered; activity: something to do.
  kind        text not null check (kind in ('notes', 'question', 'activity')),
  -- The heading it comes under on the handout; the slides before it with the same one share it.
  section     text not null default '' check (char_length(section) <= 200),
  title       text not null default '' check (char_length(title) <= 300),
  -- Cleaned by the server at the Full level. The words to fill in are in <span data-fill>.
  body_html   text not null default '' check (char_length(body_html) <= 60000),
  -- The same with those words taken out: what a student gets before the answer key.
  blank_html  text not null default '' check (char_length(blank_html) <= 60000),
  answer_html text not null default '' check (char_length(answer_html) <= 20000),
  on_handout  boolean not null default true,
  teaching    text not null default '' check (char_length(teaching) <= 5000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- A second look at the server's work: nothing is left inside a blank.
  constraint note_slides_blank check (blank_html !~ 'data-fill(>|=""|="[0-9]+">(?!</span>))'),
  constraint note_slides_answer check (kind = 'question' or answer_html = '')
);
create index note_slides_note_idx on public.note_slides (note_id, position);

alter table public.note_slides enable row level security;
create policy note_slides_select on public.note_slides for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy note_slides_shared on public.note_slides for select to authenticated
  using (teacher_id = any ((select private.shared_teacher_ids())::uuid[])
         and exists (select 1 from public.activities x where x.note_id = note_slides.note_id and x.course_id = any ((select private.shared_course_ids())::uuid[])));
create policy note_slides_moved on public.note_slides as restrictive for select to authenticated
  using (not (cardinality((select private.given_away_course_ids())) > 0 and private.gave_away('note', note_id)));
revoke all on public.note_slides from public, anon, authenticated, service_role;
grant select on public.note_slides to authenticated;

-- What a student writes on the handout on screen: theirs alone. Nobody else
-- reads it, not even their teacher, and it isn't graded.
create table public.note_writing (
  slide_id    uuid not null references public.note_slides (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  -- In the order of the slide's words to fill in.
  fills       text[] not null default '{}' check (cardinality(fills) <= 200 and octet_length(array_to_string(fills, '', '')) <= 20000),
  -- Under a question.
  written     text not null default '' check (char_length(written) <= 5000),
  updated_at  timestamptz not null default now(),
  primary key (slide_id, student_id)
);
create index note_writing_student_idx on public.note_writing (student_id);
alter table public.note_writing enable row level security;
create policy note_writing_select on public.note_writing for select to authenticated using (student_id = (select auth.uid()));
create policy leave_out_test_student on public.note_writing as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
revoke all on public.note_writing from public, anon, authenticated, service_role;
grant select on public.note_writing to authenticated;

create function private.made_here(p_note_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.note_parts p where p.note_id = p_note_id and p.provider = 'made');
$$;

-- ---------------------------------------------------------------------------
-- 2. Pictures and files on the slides: read as what they're on is read
-- ---------------------------------------------------------------------------

create function private.tg_note_slide_files()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_note uuid := coalesce(new.note_id, old.note_id);
  v_had  uuid[];
begin
  if TG_OP = 'UPDATE' and new.body_html = old.body_html and new.answer_html = old.answer_html and new.on_handout = old.on_handout then
    return new;
  end if;
  -- A file that came with a copied class stays, as for other things (private.tg_content_file_uses).
  select coalesce(array_agg(u.file_id), '{}') into v_had from public.content_file_uses u
   where u.item_id = v_note and u.item_kind in ('note_slides', 'note_student', 'note_finished');
  delete from public.content_file_uses u where u.item_id = v_note and u.item_kind in ('note_slides', 'note_student', 'note_finished');
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select distinct f.id, x.item_kind, v_note, s.teacher_id
    from public.note_slides s
    cross join lateral (
      select 'note_slides' as item_kind, private.content_file_ids(s.body_html || s.answer_html) as file_id
      union all
      select 'note_student', private.content_file_ids(s.blank_html) where s.on_handout
      union all
      select 'note_finished', private.content_file_ids(s.body_html || s.answer_html) where s.on_handout) x
    join public.content_files f on f.id = x.file_id
   where s.note_id = v_note
     and (private.works_with(s.teacher_id, f.teacher_id) or f.id = any (v_had)
          or exists (select 1 from public.content_file_uses u where u.file_id = f.id and u.teacher_id = s.teacher_id))
  on conflict do nothing;
  return coalesce(new, old);
end;
$$;

create trigger a_closed_class before insert or update or delete on public.note_slides
  for each row execute function private.tg_closed_class('note_id');
create trigger note_slides_files after insert or update or delete on public.note_slides
  for each row execute function private.tg_note_slide_files();
create trigger note_slides_immutable before update on public.note_slides
  for each row execute function private.tg_immutable_columns('id', 'note_id', 'teacher_id');

-- ---------------------------------------------------------------------------
-- 3. What already knows about notes, changed where it stands
-- ---------------------------------------------------------------------------

create or replace function pg_temp.change(p_function regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_was text := pg_get_functiondef(p_function);
begin
  if (length(v_was) - length(replace(v_was, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'made notes: % isn''t as expected', p_function;
  end if;
  execute replace(v_was, p_old, p_new);
end;
$$;

-- A copied class has the same slides, its own to change.
select pg_temp.change('private.copy_activity(uuid, uuid, uuid, uuid, integer)',
  $o$from public.note_parts p where p.note_id = a.note_id;$o$,
  $n$from public.note_parts p where p.note_id = a.note_id;
    insert into public.note_slides (note_id, teacher_id, position, kind, section, title, body_html, blank_html, answer_html, on_handout, teaching)
    select v_id, v_owner, w.position, w.kind, w.section, w.title, w.body_html, w.blank_html, w.answer_html, w.on_handout, w.teaching from public.note_slides w where w.note_id = a.note_id;$n$);

-- Files aren't swapped into notes made here, and nobody says 'made' about a file.
select pg_temp.change('private.set_note_part(uuid, text, jsonb, uuid)',
  $o$  if p_source is null or jsonb_typeof(p_source) = 'null' then$o$,
  $n$  if private.made_here(p_note_id) or p_source ->> 'provider' = 'made' then
    raise exception 'mastery_lab: these notes are made in STEMwise, so their slides, handout and answer key come from the slides' using errcode = '22023';
  end if;
  if p_source is null or jsonb_typeof(p_source) = 'null' then$n$);

-- Once students can open the notes, changes to a slide wait for Save changes,
-- so a word is never seen before it's made a blank (migration 20270411120000).
alter table public.unsaved_edits drop constraint unsaved_edits_kind_check;
alter table public.unsaved_edits add constraint unsaved_edits_kind_check
  check (kind in ('test', 'practice', 'handin', 'video', 'resource', 'syllabus', 'notes'));
create trigger unit_notes_drop_unsaved_edits after delete on public.unit_notes
  for each row execute function private.tg_drop_unsaved_edits('notes');
select pg_temp.change('private.assert_own_work(text, uuid, uuid)', $o$when 'syllabus' then$o$,
  $n$when 'notes' then exists (select 1 from public.unit_notes n where n.id = p_item_id and n.kind = 'notes' and n.teacher_id = p_uid)
       when 'syllabus' then$n$);
select pg_temp.change('private.open_work_version(text, uuid)', $o$when 'syllabus' then$o$,
  $n$when 'notes' then
        (select string_agg((to_jsonb(w) - 'updated_at')::text, ',' order by w.position, w.id) from public.note_slides w where w.note_id = p_item_id)
      when 'syllabus' then$n$);
select pg_temp.change('private.save_open_edit(text, uuid, uuid, text, jsonb)', $o$elsif p_op = 'options' and p_kind = 'syllabus' then$o$,
  $n$elsif p_op = 'slide' and p_kind = 'notes' then
    perform public.save_notes_slide(p_item_id, (p_value->>'id')::uuid, null, p_value);
  elsif p_op = 'options' and p_kind = 'syllabus' then$n$);

-- ---------------------------------------------------------------------------
-- 4. The teacher's changes
-- ---------------------------------------------------------------------------

-- "+ New → Notes → Make them here": hidden, with one slide to start from.
create function public.new_made_notes(p_course_id uuid, p_unit_id uuid, p_position integer, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id));
  v_id  uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  perform private.check_link_fields(p_title, null, false);
  insert into public.unit_notes (teacher_id, kind, title) values (v_uid, 'notes', btrim(p_title)) returning id into v_id;
  perform private.add_note_activity(p_course_id, p_unit_id, p_position, 'notes', v_id, v_uid);
  insert into public.note_parts (note_id, part, teacher_id, provider)
  select v_id, p, v_uid, 'made' from unnest(array['slides', 'student', 'finished']) p;
  insert into public.note_slides (note_id, teacher_id, position, kind) values (v_id, v_uid, 1, 'notes');
  return v_id;
end;
$$;

-- A new slide (p_id null) at p_position, or last; or changes to one: any of
-- {"kind", "section", "title", "body_html" with "blank_html", "answer_html", "on_handout", "teaching"}.
-- A slide's page is open in two windows, or by two teachers, more often than
-- not. So p_slide has only what was changed, and can also say:
--   was     those same things as the page had them. If one of them is
--           something else by now, nothing is saved (detail 'clash').
--   hidden  true: the page thinks students can't open the notes. If they can
--           by now, nothing is saved (detail 'showing'): a word would reach
--           them before it's made a blank.
create function public.save_notes_slide(p_note_id uuid, p_id uuid, p_position integer, p_slide jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_id, p_slide));
  v_id  uuid := p_id;
  v_n   integer;
  v_now jsonb;
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  if not private.made_here(p_note_id) then
    raise exception 'mastery_lab: these notes are files, so their slides are changed in the file' using errcode = '22023';
  end if;
  if p_slide ? 'body_html' <> p_slide ? 'blank_html' then
    raise exception 'mastery_lab: the slide couldn''t be saved. Reload the page' using errcode = '22023';
  end if;
  if p_id is null then
    select count(*) into v_n from public.note_slides s where s.note_id = p_note_id;
    if v_n >= 100 then
      raise exception 'mastery_lab: these notes have 100 slides, which is the most they can have' using errcode = '22023';
    end if;
    v_n := least(greatest(coalesce(p_position, v_n + 1), 1), v_n + 1);
    update public.note_slides s set position = s.position + 1 where s.note_id = p_note_id and s.position >= v_n;
    insert into public.note_slides (note_id, teacher_id, position, kind, section, title, body_html, blank_html, answer_html, on_handout, teaching)
    values (p_note_id, v_uid, v_n, coalesce(p_slide ->> 'kind', 'notes'), coalesce(btrim(p_slide ->> 'section'), ''), coalesce(btrim(p_slide ->> 'title'), ''),
            coalesce(p_slide ->> 'body_html', ''), coalesce(p_slide ->> 'blank_html', ''), coalesce(p_slide ->> 'answer_html', ''),
            coalesce((p_slide ->> 'on_handout')::boolean, coalesce(p_slide ->> 'kind', 'notes') <> 'activity'), coalesce(p_slide ->> 'teaching', ''))
    returning id into v_id;
  else
    select to_jsonb(s) into v_now from public.note_slides s where s.id = p_id and s.note_id = p_note_id for update;
    if v_now is null then
      raise exception 'mastery_lab: this slide was removed somewhere else, so your change to it can''t be saved. Reload the page to see the slides there are now' using errcode = '22023';
    end if;
    if coalesce((p_slide ->> 'hidden')::boolean, false)
       and exists (select 1 from public.unit_notes n join public.activities a on a.note_id = n.id where n.id = p_note_id and n.visible and private.unit_shown(a.unit_id)) then
      raise exception 'mastery_lab: students can see these notes now' using errcode = '55000', detail = 'showing';
    end if;
    if exists (select 1 from jsonb_each_text(coalesce(p_slide -> 'was', '{}')) w
                where w.key in ('section', 'title', 'body_html', 'answer_html', 'on_handout', 'teaching')
                  and v_now ->> w.key is distinct from w.value and v_now ->> w.key is distinct from p_slide ->> w.key) then
      raise exception 'mastery_lab: this slide was changed somewhere else' using errcode = '55000', detail = 'clash';
    end if;
    update public.note_slides s
       set section = coalesce(btrim(p_slide ->> 'section'), s.section),
           title = coalesce(btrim(p_slide ->> 'title'), s.title),
           body_html = coalesce(p_slide ->> 'body_html', s.body_html),
           blank_html = coalesce(p_slide ->> 'blank_html', s.blank_html),
           answer_html = coalesce(p_slide ->> 'answer_html', s.answer_html),
           on_handout = coalesce((p_slide ->> 'on_handout')::boolean, s.on_handout),
           teaching = coalesce(p_slide ->> 'teaching', s.teaching),
           updated_at = now()
     where s.id = p_id and s.note_id = p_note_id;
  end if;
  update public.unit_notes n set updated_at = now() where n.id = p_note_id;
  return v_id;
exception when check_violation then
  raise exception 'mastery_lab: that slide is too long. Split it into two' using errcode = '22023';
end;
$$;

create function public.remove_notes_slide(p_note_id uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_id));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  if (select count(*) from public.note_slides s where s.note_id = p_note_id) < 2 then
    raise exception 'mastery_lab: notes need at least one slide. Remove the notes instead' using errcode = '22023';
  end if;
  delete from public.note_slides s where s.id = p_id and s.note_id = p_note_id;
  perform private.number_slides(p_note_id, null);
  update public.unit_notes n set updated_at = now() where n.id = p_note_id;
end;
$$;

-- 1, 2, 3…, in this order. One not in the list, added meanwhile, goes last.
create function private.number_slides(p_note_id uuid, p_ids uuid[])
returns void
language sql
set search_path = ''
as $$
  update public.note_slides s
     set position = o.n
    from (select x.id, row_number() over (order by array_position(p_ids, x.id) nulls last, x.position, x.created_at) as n
            from public.note_slides x where x.note_id = p_note_id) o
   where s.id = o.id and s.position <> o.n;
$$;

create function public.order_notes_slides(p_note_id uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_ids));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  perform private.number_slides(p_note_id, p_ids);
  update public.unit_notes n set updated_at = now() where n.id = p_note_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The handout and the answer key, for whoever may read them
-- ---------------------------------------------------------------------------

-- Null for someone who may not. p_part 'student': the words taken out.
create function public.read_made_notes(p_note_id uuid, p_part text)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  if not (case p_part
       when 'student' then private.teaches_note(p_note_id) or private.can_read_note(p_note_id) or private.family_can_read('note', p_note_id)
       when 'finished' then private.can_read_finished(p_note_id)
       else false end) then
    return null;
  end if;
  -- The title too: an observer can't read the notes' own row.
  return (select jsonb_build_object('title', (select n.title from public.unit_notes n where n.id = p_note_id), 'parts',
                                    coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'section', s.section, 'title', s.title,
                                                       'html', case when p_part = 'finished' then s.body_html else s.blank_html end,
                                                       'answer', case when p_part = 'finished' then s.answer_html else '' end) order by s.position), '[]'))
            from public.note_slides s where s.note_id = p_note_id and s.on_handout);
end;
$$;

-- A student's own writing: [{"slide", "fills", "written"}], each a whole slide's.
create function public.save_my_notes(p_note_id uuid, p_slides jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if private.teaches_note(p_note_id) or not private.can_read_note(p_note_id) then
    perform private.deny();
  end if;
  if p_slides is null or jsonb_typeof(p_slides) <> 'array' or jsonb_array_length(p_slides) not between 1 and 100 then
    raise exception 'mastery_lab: nothing to save' using errcode = '22023';
  end if;
  insert into public.note_writing (slide_id, student_id, fills, written)
  select distinct on (s.id) s.id, v_uid, array(select left(f.v, 200) from jsonb_array_elements_text(e.v -> 'fills') with ordinality as f(v, n) order by f.n), coalesce(e.v ->> 'written', '')
    from jsonb_array_elements(p_slides) with ordinality as e(v, n)
    -- One taken off the handout meanwhile is left out.
    join public.note_slides s on s.id = (e.v ->> 'slide')::uuid and s.note_id = p_note_id and s.on_handout
   order by s.id, e.n desc
  on conflict (slide_id, student_id) do update set fills = excluded.fills, written = excluded.written, updated_at = now();
exception when check_violation then
  raise exception 'mastery_lab: that''s too long to save. Shorten it' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.made_here(uuid) from public, anon, authenticated, service_role;
revoke all on function private.tg_note_slide_files() from public, anon, authenticated, service_role;
revoke all on function private.number_slides(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.new_made_notes(uuid, uuid, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.save_notes_slide(uuid, uuid, integer, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.remove_notes_slide(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.order_notes_slides(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.save_my_notes(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_my_notes(uuid, jsonb) to authenticated;
revoke all on function public.read_made_notes(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.new_made_notes(uuid, uuid, integer, text) to authenticated;
grant execute on function public.save_notes_slide(uuid, uuid, integer, jsonb) to authenticated;
grant execute on function public.remove_notes_slide(uuid, uuid) to authenticated;
grant execute on function public.order_notes_slides(uuid, uuid[]) to authenticated;
grant execute on function public.read_made_notes(uuid, text) to authenticated;
