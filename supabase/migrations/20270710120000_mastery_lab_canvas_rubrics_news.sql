-- Rubrics and announcements from a Canvas course (docs/canvas-course-import-plan.md
-- §2). Needs 20270702120000.
--
--   1. The import's items can be a rubric or an announcement ('news').
--   2. A rubric goes in the class's list. Hand-ins Canvas scored with it get
--      it once the import's points are in place, and it sets the score only
--      when its total is what the hand-in is worth: a score never changes size
--      without the teacher.
--   3. An announcement becomes a class news draft. Nothing is ever posted.
--   4. teacher_class_posts: drafts have a limit of their own, so many imported
--      ones can't push older posts off the list.
--
-- The app that's live now keeps working, so the database can go first. Undo:
-- put finish_course_import (20270405120000) and teacher_class_posts
-- (20270620120000) back, then drop what this makes.

-- ---------------------------------------------------------------------------
-- 1. Two more kinds of item
-- ---------------------------------------------------------------------------

alter table public.course_import_items drop constraint course_import_items_kind_check;
alter table public.course_import_items add constraint course_import_items_kind_check
  check (kind in ('unit', 'skill', 'quiz', 'page', 'note', 'rubric', 'news'));
alter table public.course_import_items drop constraint course_import_items_result_kind_check;
alter table public.course_import_items add constraint course_import_items_result_kind_check
  check (result_kind in ('unit', 'skill', 'practice', 'assessment', 'resource', 'syllabus', 'note', 'hand_in', 'video', 'rubric', 'news'));
alter table public.canvas_links drop constraint canvas_links_kind_check;
alter table public.canvas_links add constraint canvas_links_kind_check
  check (kind in ('unit', 'skill', 'question', 'practice', 'assessment', 'resource', 'syllabus', 'passage', 'note', 'hand_in', 'video', 'rubric', 'news'));

-- ---------------------------------------------------------------------------
-- 2. Rubrics
-- ---------------------------------------------------------------------------

create function public.import_course_rubric(p_import_id uuid, p_token uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_item   public.course_import_items;
  v_course uuid;
  v_rubric jsonb;
  v_id     uuid;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id and i.kind = 'rubric' for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  if v_item.status <> 'waiting' then
    return;
  end if;
  v_rubric := private.valid_rubric(v_item.content -> 'rubric' || jsonb_build_object('name', v_item.title));

  -- Brought over before (the teacher may have changed it since), or the class has the very same one.
  select l.target_id into v_id from public.canvas_links l
    join public.rubrics r on r.id = l.target_id and r.course_id = v_course
   where l.course_id = v_course and l.kind = 'rubric' and l.source_id = v_item.source_id;
  if v_id is null then
    select r.id into v_id from public.rubrics r
     where r.course_id = v_course and r.archived_at is null and r.rubric = v_rubric
     order by r.created_at, r.id limit 1;
  end if;
  if v_id is null and (select count(*) from public.rubrics r where r.course_id = v_course) >= 200 then
    update public.course_import_items i
       set status = 'failed', content = '{}'::jsonb, notes = i.notes || '[{"code": "rubric-list-full"}]'::jsonb
     where i.id = v_item.id;
    return;
  end if;

  if v_id is not null then
    update public.course_import_items i
       set status = 'skipped', result_id = v_id, result_kind = 'rubric', content = '{}'::jsonb,
           notes = i.notes || '[{"code": "rubric-already-here"}]'::jsonb
     where i.id = v_item.id;
  else
    v_id := public.create_rubric(v_course, v_rubric);
    update public.course_import_items i
       set status = 'imported', result_id = v_id, result_kind = 'rubric', content = '{}'::jsonb
     where i.id = v_item.id;
  end if;
  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, 'rubric', v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
end;
$$;

-- Puts each rubric on the hand-ins this import made that Canvas scored with
-- it. Run after apply_import_grades, which sets their points.
create function private.apply_import_rubrics(p_import_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row    record;
  v_total  numeric;
  v_canvas numeric;
  v_grades boolean;
  v_sets   boolean;
  v_note   jsonb;
begin
  for v_row in
    select i.id, i.result_id, i.result_kind, i.notes, i.grade, r.id as rubric_id, r.rubric, h.points
      from public.course_import_items i
      join public.course_import_items x on x.import_id = i.import_id and x.kind = 'rubric' and x.source_id = i.grade -> 'rubric' ->> 'id'
      join public.rubrics r on r.id = x.result_id
      left join public.hand_ins h on i.result_kind = 'hand_in' and h.id = i.result_id
     where i.import_id = p_import_id and i.status = 'imported' and i.kind in ('page', 'quiz')
       and not i.notes @> '[{"code": "quiz-already-here"}]'::jsonb
     order by i.position
  loop
    if v_row.points is null then
      -- A quiz, a video lesson or a resource: the teacher decides where it goes.
      v_note := jsonb_build_object('code', 'rubric-for-you', 'text', v_row.rubric ->> 'name');
    else
      v_total := private.rubric_total(v_row.rubric);
      v_canvas := case when jsonb_typeof(v_row.grade -> 'points') = 'number' then (v_row.grade ->> 'points')::numeric else 0 end;
      v_grades := v_row.grade -> 'rubric' -> 'grading' = 'true'::jsonb and v_row.rubric ->> 'scoring' = 'points' and v_total > 0;
      -- With no points in Canvas, the rubric's are the only ones there are.
      v_sets := v_grades and (v_total = v_row.points or v_canvas <= 0);
      perform public.save_hand_in(v_row.result_id, jsonb_build_object('rubric_use', jsonb_build_object(
        'rubric', v_row.rubric, 'rubric_id', v_row.rubric_id, 'sets_score', v_sets,
        'show_total', not coalesce(v_row.grade -> 'rubric' -> 'hideTotal' = 'true'::jsonb or v_row.grade -> 'rubric' -> 'hidePoints' = 'true'::jsonb, false))));
      v_note := case when v_sets then jsonb_build_object('code', 'rubric-sets-score', 'text', v_row.rubric ->> 'name')
                     when v_grades then jsonb_build_object('code', 'rubric-points-differ', 'count', v_total, 'total', v_row.points)
                     else jsonb_build_object('code', 'rubric-for-feedback', 'text', v_row.rubric ->> 'name') end;
      if v_sets then
        v_row.notes := (select coalesce(jsonb_agg(n.v order by n.at), '[]'::jsonb)
                          from jsonb_array_elements(v_row.notes) with ordinality n(v, at) where n.v ->> 'code' <> 'no-points');
      end if;
    end if;
    update public.course_import_items i set notes = v_row.notes || jsonb_build_array(v_note) where i.id = v_row.id;
  end loop;
end;
$$;

-- As in 20270405120000, plus the rubrics.
create or replace function public.finish_course_import(p_import_id uuid, p_token uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  if exists (select 1 from public.course_import_items i
              where i.import_id = p_import_id
                and (i.status = 'waiting' or (i.kind = 'page' and i.status = 'imported' and i.content ? 'html'))) then
    raise exception 'mastery_lab: some items aren''t imported yet' using errcode = '55000';
  end if;
  perform private.arrange_course_import(p_import_id, v_uid);
  perform private.apply_import_grades(p_import_id, v_uid);
  perform private.apply_import_rubrics(p_import_id);
  update public.course_import_items i set content = '{}'::jsonb where i.import_id = p_import_id;
  update public.course_imports i
     set status = 'done', lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Announcements
-- ---------------------------------------------------------------------------

-- One draft, for every open period of the class, with its words already made
-- into a post's (the app cleans them, as when a teacher writes one).
create function public.import_course_news(p_import_id uuid, p_token uuid, p_item_id uuid, p_html text, p_notes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_item   public.course_import_items;
  v_course uuid;
  v_notes  jsonb := coalesce(p_notes, '[]'::jsonb);
  v_note   jsonb;
  v_id     uuid;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id and i.kind = 'news' for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  if v_item.status <> 'waiting' then
    return;
  end if;
  if jsonb_typeof(v_notes) <> 'array' or jsonb_array_length(v_notes) > 20 then
    raise exception 'mastery_lab: invalid notes' using errcode = '22023';
  end if;
  for v_note in select * from jsonb_array_elements(v_notes) loop
    if jsonb_typeof(v_note) <> 'object' or jsonb_typeof(v_note -> 'code') is distinct from 'string'
       or char_length(v_note ->> 'code') > 40 or v_note - 'code' - 'count' - 'text' <> '{}'::jsonb
       or char_length(coalesce(v_note ->> 'text', '')) > 500 then
      raise exception 'mastery_lab: invalid notes' using errcode = '22023';
    end if;
  end loop;

  select l.target_id into v_id from public.canvas_links l
    join public.class_posts p on p.id = l.target_id and p.teacher_id = v_uid
   where l.course_id = v_course and l.kind = 'news' and l.source_id = v_item.source_id;
  if v_id is not null then
    update public.course_import_items i
       set status = 'skipped', result_id = v_id, result_kind = 'news', content = '{}'::jsonb,
           notes = i.notes || '[{"code": "news-already-here"}]'::jsonb
     where i.id = v_item.id;
    return;
  end if;
  if (select count(*) from public.class_posts p where p.teacher_id = v_uid and p.appears_at is null) >= 200 then
    update public.course_import_items i
       set status = 'failed', content = '{}'::jsonb, notes = i.notes || '[{"code": "news-full"}]'::jsonb
     where i.id = v_item.id;
    return;
  end if;

  if char_length(coalesce(p_html, '')) > 500000 then
    p_html := '';
    v_notes := '[{"code": "page-text-failed"}]'::jsonb;
  end if;
  -- The newest in Canvas first in the list of drafts.
  insert into public.class_posts (teacher_id, title, body_html, updated_at)
  values (v_uid, btrim(v_item.title), coalesce(p_html, ''), v_import.created_at - v_item.position * interval '1 millisecond')
  returning id into v_id;
  insert into public.class_post_periods (post_id, class_id, teacher_id)
  select v_id, c.id, v_uid from public.classes c where c.course_id = v_course and c.teacher_id = v_uid and c.archived_at is null;
  if not found then
    v_notes := v_notes || '[{"code": "news-no-period"}]'::jsonb;
  end if;
  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, 'news', v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
  update public.course_import_items i
     set status = 'imported', result_id = v_id, result_kind = 'news', content = '{}'::jsonb, notes = i.notes || v_notes
   where i.id = v_item.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The teacher's class news
-- ---------------------------------------------------------------------------

-- As in 20270620120000: up to 200 posts and, apart from them, 200 drafts; and a
-- post with no periods left still opens.
create or replace function public.teacher_class_posts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_seen boolean;
begin
  select coalesce(n.show_seen, false) into v_seen from (select 1) one left join public.news_state n on n.user_id = v_uid;
  return jsonb_build_object('show_seen', v_seen, 'posts', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'title', p.title, 'body_html', p.body_html, 'appears_at', p.appears_at, 'ends_at', p.ends_at, 'shows_for', p.shows_for,
             'stopped_at', p.stopped_at, 'changed_at', p.changed_at, 'updated_at', p.updated_at,
             'showing', coalesce((select bool_or(private.post_showing(p, pp.unit_ended_at)) from public.class_post_periods pp where pp.post_id = p.id), false),
             'periods', (select coalesce(jsonb_agg(jsonb_build_object('class_id', c.id, 'course_id', c.course_id, 'course', co.name,
                                                             'period', coalesce(nullif(btrim(c.section), ''), c.name))
                                          order by co.name, c.section, c.id), '[]'::jsonb)
                           from public.class_post_periods pp join public.classes c on c.id = pp.class_id join public.courses co on co.id = c.course_id
                          where pp.post_id = p.id),
             'students', case when v_seen and p.appears_at <= now() then st.students end,
             'seen', case when v_seen and p.appears_at <= now() then st.seen end)
             order by coalesce(p.appears_at, p.updated_at) desc, p.id)
      from ((select * from public.class_posts x where x.teacher_id = v_uid and x.appears_at is not null order by x.appears_at desc limit 200)
            union all
            (select * from public.class_posts x where x.teacher_id = v_uid and x.appears_at is null order by x.updated_at desc limit 200)) p
      left join lateral (
        select count(distinct ce.student_id)::int as students,
               count(distinct ce.student_id) filter (where s.seen_at >= coalesce(p.changed_at, p.appears_at))::int as seen
          from public.class_post_periods pp
          join public.class_enrollments ce on ce.class_id = pp.class_id and ce.status = 'active' and not private.is_test_student(ce.student_id)
          left join public.class_post_seen s on s.post_id = p.id and s.student_id = ce.student_id
         where v_seen and pp.post_id = p.id) st on true), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.apply_import_rubrics(uuid), public.import_course_rubric(uuid, uuid, uuid), public.import_course_news(uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.import_course_rubric(uuid, uuid, uuid), public.import_course_news(uuid, uuid, uuid, text, jsonb) to authenticated;
