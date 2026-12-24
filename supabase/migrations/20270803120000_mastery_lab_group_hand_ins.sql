-- =============================================================================
-- One hand-in for a whole group (docs/some-students-design.md §5).
--
--   hand_ins.group_set_id   whose groups hand in together; null (as today): each
--                           student hands in their own
--   hand_in_groups          who's with whom, kept from the first hand-in on
--   hand_in_versions        a group's hand-in is one version (the source) for
--                           whoever pressed the button, and a copy for each of
--                           the others that points to it. The files are shared,
--                           so every list, count and grade that reads "this
--                           student's newest version" keeps working
--   hand_in_grades          the teacher scores the source; triggers bring the
--                           score to the copies. member_total is one student's
--                           own score, counted instead of the group's
--
-- Nothing changes for hand-ins that exist: group_set_id is null for all of them.
-- =============================================================================

alter table public.hand_ins
  add column group_set_id uuid references public.student_group_sets (id) on delete set null;
create index hand_ins_group_set_idx on public.hand_ins (group_set_id) where group_set_id is not null;

create table public.hand_in_groups (
  assignment_id uuid not null,
  class_id      uuid not null,
  teacher_id    uuid not null,
  student_id    uuid not null,
  set_id        uuid not null,
  -- No foreign key: the group may go later, and this work still knows it.
  group_id      uuid not null,
  group_name    text not null check (char_length(group_name) between 1 and 60),
  primary key (assignment_id, student_id),
  foreign key (assignment_id, class_id, teacher_id) references public.hand_in_assignments (id, class_id, teacher_id) on delete cascade,
  foreign key (class_id, student_id) references public.class_enrollments (class_id, student_id) on delete cascade
);
create index hand_in_groups_student_idx on public.hand_in_groups (class_id, student_id);
create index hand_in_groups_group_idx on public.hand_in_groups (assignment_id, group_id);

alter table public.hand_in_groups enable row level security;
create policy hand_in_groups_select on public.hand_in_groups for select to authenticated
  using (private.is_class_teacher(class_id));
create policy leave_out_test_student on public.hand_in_groups as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
revoke all on public.hand_in_groups from public, anon, authenticated, service_role;
grant select on public.hand_in_groups to authenticated;

alter table public.hand_in_versions
  add column group_id uuid,
  add column group_name text check (char_length(group_name) between 1 and 60),
  add column source_version_id uuid references public.hand_in_versions (id) on delete restrict,
  add constraint hand_in_versions_group check ((group_id is null) = (group_name is null) and (source_version_id is null or group_id is not null));
create index hand_in_versions_source_idx on public.hand_in_versions (source_version_id) where source_version_id is not null;

alter table public.hand_in_grades
  add column member_total numeric(7,2) check (member_total >= 0);

-- Files a teammate added: read through the pages that show them.
create index hand_in_pages_student_idx on public.hand_in_pages (assignment_id, student_id);

-- -----------------------------------------------------------------------------
-- 1. Which group
-- -----------------------------------------------------------------------------

-- The student's group for this work, and who is in it: as it was at the first
-- hand-in, and for someone who wasn't in a group then, as it is now. Nothing for
-- the Test student, or when each student hands in their own.
create function private.hand_in_group(p_assignment_id uuid, p_student_id uuid)
returns table (group_id uuid, group_name text, students uuid[])
language sql stable security definer set search_path = '' as $$
  with work as (
    select ha.id, ha.class_id, h.group_set_id as set_id
      from public.hand_in_assignments ha join public.hand_ins h on h.id = ha.hand_in_id
     where ha.id = p_assignment_id and h.group_set_id is not null
  ), placed as (
    select k.student_id, k.group_id, k.group_name
      from work w join public.hand_in_groups k on k.assignment_id = w.id and k.set_id = w.set_id
    union all
    select m.student_id, g.id, g.name
      from work w
      join public.student_group_members m on m.set_id = w.set_id and m.class_id = w.class_id
      join public.student_groups g on g.id = m.group_id
     where not exists (select 1 from public.hand_in_groups k
                        where k.assignment_id = w.id and k.set_id = w.set_id and k.student_id = m.student_id)
  ), mine as (
    select p.group_id, p.group_name from placed p where p.student_id = p_student_id
  )
  select mine.group_id, mine.group_name, array_agg(p.student_id)
    from mine
    join placed p on p.group_id = mine.group_id
    join work w on true
    join public.class_enrollments e on e.class_id = w.class_id and e.student_id = p.student_id and e.status = 'active'
   where private.is_given(p_assignment_id, p.student_id)
   group by mine.group_id, mine.group_name;
$$;

-- What the student's page says about it.
create function public.my_hand_in_group(p_assignment_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role('student');
  v_set text;
begin
  select s.name into v_set
    from public.hand_in_assignments ha
    join public.hand_ins h on h.id = ha.hand_in_id
    join public.student_group_sets s on s.id = h.group_set_id
    join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v_uid and e.status = 'active'
   where ha.id = p_assignment_id and ha.archived_at is null and private.open_to(ha.id, v_uid, ha.opens_at);
  if v_set is null then
    return null;
  end if;
  return jsonb_build_object('set', v_set) || coalesce((
    select jsonb_build_object('group', g.group_name, 'members', (
             select jsonb_agg(jsonb_build_object('name', p.display_name, 'me', p.id = v_uid) order by p.id <> v_uid, p.display_name)
               from public.profiles p where p.id = any (g.students)))
      from private.hand_in_group(p_assignment_id, v_uid) g), '{}'::jsonb)
    || coalesce((
    select jsonb_build_object('by', p.display_name, 'by_me', v.source_version_id is null, 'at', v.handed_in_at, 'handed_in_for', v.group_name)
      from public.hand_in_versions v
      left join public.hand_in_versions o on o.id = v.source_version_id
      join public.profiles p on p.id = coalesce(o.student_id, v.student_id)
     where v.assignment_id = p_assignment_id and v.student_id = v_uid and v.group_id is not null
       and not exists (select 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_uid and n.version > v.version)),
    '{}'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Handing in for the group
-- -----------------------------------------------------------------------------

-- After a student hands in: the same version for everyone else in the group. Each
-- copy has its student's own number and due time.
create function private.share_hand_in(p_version_id uuid)
returns void
language plpgsql set search_path = '' as $$
declare
  v       public.hand_in_versions;
  v_set   uuid;
  v_group record;
  v_other uuid;
  v_id    uuid;
  v_due   timestamptz;
begin
  select * into v from public.hand_in_versions x where x.id = p_version_id;
  select h.group_set_id into v_set from public.hand_in_assignments ha join public.hand_ins h on h.id = ha.hand_in_id
   where ha.id = v.assignment_id;
  if v_set is null then
    return;
  end if;
  -- The first hand-in keeps the period's groups as they are for this work.
  if not exists (select 1 from public.hand_in_groups k where k.assignment_id = v.assignment_id and k.set_id = v_set) then
    delete from public.hand_in_groups k where k.assignment_id = v.assignment_id;
    insert into public.hand_in_groups (assignment_id, class_id, teacher_id, student_id, set_id, group_id, group_name)
    select v.assignment_id, v.class_id, v.teacher_id, m.student_id, v_set, g.id, g.name
      from public.student_group_members m join public.student_groups g on g.id = m.group_id
     where m.set_id = v_set and m.class_id = v.class_id;
  end if;
  select * into v_group from private.hand_in_group(v.assignment_id, v.student_id);
  if v_group.group_id is null then
    return;
  end if;
  -- Someone placed in a group later stays in it for this work too.
  insert into public.hand_in_groups (assignment_id, class_id, teacher_id, student_id, set_id, group_id, group_name)
  select v.assignment_id, v.class_id, v.teacher_id, x, v_set, v_group.group_id, v_group.group_name from unnest(v_group.students) x
  on conflict do nothing;
  update public.hand_in_versions x set group_id = v_group.group_id, group_name = v_group.group_name where x.id = v.id;
  foreach v_other in array v_group.students loop
    continue when v_other = v.student_id;
    v_due := private.hand_in_due_at(v.assignment_id, v_other);
    insert into public.hand_in_versions (assignment_id, class_id, teacher_id, student_id, version, due_at, late, page_count, preview_path,
                                         group_id, group_name, source_version_id)
    select v.assignment_id, v.class_id, v.teacher_id, v_other,
           (select coalesce(max(n.version), 0) + 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_other),
           v_due, v_due is not null and now() > v_due, v.page_count, v.preview_path, v_group.group_id, v_group.group_name, v.id
    returning id into v_id;
    insert into public.hand_in_pages (assignment_id, class_id, student_id, version_id, position, rotation, kind, source, path, thumb_path,
                                      width, height, sharpness, brightness, bytes, original_path, original_name)
    select p.assignment_id, p.class_id, v_other, v_id, p.position, p.rotation, p.kind, p.source, p.path, p.thumb_path,
           p.width, p.height, p.sharpness, p.brightness, p.bytes, p.original_path, p.original_name
      from public.hand_in_pages p where p.version_id = v.id;
  end loop;
end;
$$;

-- The put-together PDF is made once, for the source.
create function private.tg_share_stitch()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.hand_in_versions x
     set stitch_status = new.stitch_status, pdf_path = new.pdf_path, stitched_at = new.stitched_at, stitch_ms = new.stitch_ms
   where x.source_version_id = new.id;
  return null;
end;
$$;
create trigger hand_in_versions_share_stitch after update of stitch_status, pdf_path on public.hand_in_versions
  for each row when (new.group_id is not null and new.source_version_id is null) execute function private.tg_share_stitch();

-- -----------------------------------------------------------------------------
-- 3. The group's score
-- -----------------------------------------------------------------------------

-- Whatever is saved on the source's score is on every copy too. A student's own
-- score (member_total) is theirs alone.
create function private.tg_share_grade()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.hand_in_grades as g (version_id, assignment_id, class_id, teacher_id, student_id, rubric_points, rubric_comments,
                                          total, own_total, note, graded_at, updated_at, out_of, scored_with, regrade)
  select v.id, v.assignment_id, v.class_id, v.teacher_id, v.student_id, new.rubric_points, new.rubric_comments,
         new.total, new.own_total, new.note, new.graded_at, new.updated_at, new.out_of, new.scored_with, new.regrade
    from public.hand_in_versions v where v.source_version_id = new.version_id
  on conflict (version_id) do update
     set rubric_points = excluded.rubric_points, rubric_comments = excluded.rubric_comments, total = excluded.total,
         own_total = excluded.own_total, note = excluded.note, graded_at = excluded.graded_at, updated_at = excluded.updated_at,
         out_of = excluded.out_of, scored_with = excluded.scored_with, regrade = excluded.regrade;
  return null;
end;
$$;
create trigger hand_in_grades_share after insert or update on public.hand_in_grades
  for each row execute function private.tg_share_grade();

-- The group is graded again and the work is worth something else now: a student's
-- own score keeps its share of it (6 of 10 is then 12 of 20).
create function private.tg_member_score_worth()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_points numeric;
begin
  select h.points into v_points from public.hand_in_assignments ha join public.hand_ins h on h.id = ha.hand_in_id where ha.id = new.assignment_id;
  new.member_total := round(new.member_total * v_points / old.out_of, 2);
  return new;
end;
$$;
create trigger hand_in_grades_member_worth before update on public.hand_in_grades
  for each row when (new.member_total is not null and old.out_of > 0 and new.out_of is null and new.graded_at is distinct from old.graded_at)
  execute function private.tg_member_score_worth();

-- One student's own score instead of the group's, or (null) the group's again.
create function public.set_group_member_score(p_version_id uuid, p_student_id uuid, p_total numeric)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v    public.hand_in_versions := private.hand_in_version_for_grading(p_version_id);
  v_g  public.hand_in_grades;
  v_of numeric;
begin
  select g.* into v_g from public.hand_in_grades g join public.hand_in_versions x on x.id = g.version_id
   where x.student_id = p_student_id and v.id in (x.id, x.source_version_id) for update of g;
  if v.group_id is null or (v_g.version_id is null and not exists (
       select 1 from public.hand_in_versions x where x.student_id = p_student_id and v.id in (x.id, x.source_version_id))) then
    perform private.deny();
  end if;
  if p_total is not null then
    if v_g.total is null then
      raise exception 'mastery_lab: score the group first' using errcode = '55000';
    end if;
    select greatest(coalesce(v_g.out_of, h.points), v_g.total) into v_of
      from public.hand_in_assignments ha join public.hand_ins h on h.id = ha.hand_in_id where ha.id = v.assignment_id;
    if p_total < 0 or p_total > v_of then
      raise exception 'mastery_lab: the score must be between 0 and %', trim_scale(v_of) using errcode = '22023';
    end if;
  end if;
  update public.hand_in_grades g set member_total = round(p_total, 2) where g.version_id = v_g.version_id;
end;
$$;

-- Groups can't go while work that's still in the class uses them.
create or replace function public.delete_group_set(p_set_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v       public.student_group_sets := private.lock_group_set(p_set_id, private.require_role('teacher'));
  v_title text;
begin
  select h.title into v_title from public.hand_ins h where h.group_set_id = v.id and h.archived_at is null order by h.title limit 1;
  if v_title is not null then
    raise exception 'mastery_lab: "%" is handed in by these groups. Change who hands it in first.', v_title using errcode = '23503';
  end if;
  delete from public.student_group_sets s where s.id = v.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. What meets a group's hand-in. Each of these is as it was, with one thing added.
-- -----------------------------------------------------------------------------

-- Who hands it in is one of the hand-in's settings: a set of tables or teams of the same class, or null.

create or replace function public.save_hand_in(p_hand_in_id uuid, p_settings jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_role('teacher');
  v_item public.hand_ins;
  v_key  text;
  v_val  jsonb;
  v_use  public.hand_in_rubrics;
  v_sets boolean := false;
  v_rich boolean := false;
  v_was  numeric;
  v_rows jsonb;
begin
  v_item := private.lock_own_hand_in(p_hand_in_id, v_uid);
  v_was := v_item.points;
  select * into v_use from public.hand_in_rubrics u where u.hand_in_id = v_item.id;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    case v_key
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or char_length(btrim(v_val #>> '{}')) not between 1 and 200 then
          raise exception 'mastery_lab: give the hand-in a title' using errcode = '22023';
        end if;
        v_item.title := btrim(v_val #>> '{}');
      when 'instructions' then
        if jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > 10000 then
          raise exception 'mastery_lab: instructions can be at most 10,000 characters' using errcode = '22023';
        end if;
        v_item.instructions := v_val #>> '{}';
      when 'instructions_html' then
        -- The one editor (Full); the old plain text is cleared once rich text is saved.
        if jsonb_typeof(v_val) not in ('string', 'null') or char_length(coalesce(v_val #>> '{}', '')) > 20000 then
          raise exception 'mastery_lab: instructions are too long (at most 20,000 characters with formatting)' using errcode = '22023';
        end if;
        v_item.instructions_html := nullif(v_val #>> '{}', '');
        v_item.instructions := '';
      when 'points' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <= 0 or (v_val #>> '{}')::numeric > 1000
           or (v_val #>> '{}')::numeric <> round((v_val #>> '{}')::numeric, 2) then
          raise exception 'mastery_lab: points must be more than 0 and at most 1000' using errcode = '22023';
        end if;
        v_item.points := (v_val #>> '{}')::numeric;
      when 'rubric' then
        -- Names and points alone, as before rubrics had levels.
        v_val := private.clean_rubric(v_val);
        v_rows := v_val;
        v_use := private.hand_in_rubric_from(v_item, case when jsonb_array_length(v_val) > 0 then jsonb_build_object('rubric',
                   jsonb_build_object('name', left(v_item.title, 193) || ' rubric', 'rows', v_val)) end);
        v_sets := true;
      when 'rubric_use' then
        v_use := private.hand_in_rubric_from(v_item, v_val);
        v_sets := true;
        v_rich := true;
      when 'photo_sharpness' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('class', 'normal', 'relaxed', 'off') then
          raise exception 'mastery_lab: the sharpness check is Normal, Relaxed or Off' using errcode = '22023';
        end if;
        v_item.photo_sharpness := nullif(v_val #>> '{}', 'class');
      when 'file_types' then
        v_item.file_types := private.clean_file_types(v_val);
      when 'group_set_id' then
        v_item.group_set_id := nullif(v_val #>> '{}', '')::uuid;
        if v_item.group_set_id is not null and not exists (
             select 1 from public.student_group_sets s join public.activities a on a.course_id = s.course_id and a.hand_in_id = v_item.id
              where s.id = v_item.group_set_id and s.teacher_id = v_uid and s.kind <> 'list') then
          raise exception 'mastery_lab: those groups are gone. Pick others.' using errcode = '22023';
        end if;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
  if v_use.sets_score then
    v_item.points := private.rubric_total(v_use.rubric);
    if v_item.points <= 0 then
      raise exception 'mastery_lab: a rubric that sets the score needs a row with points' using errcode = '22023';
    end if;
  end if;
  if v_sets then
    -- What students see of it before they hand in.
    v_item.rubric := case when v_rows is not null and not v_rich then v_rows
                          when v_use.show_before then v_use.rubric -> 'rows' else '[]'::jsonb end;
    v_item.rubric_look := case when v_use.hand_in_id is not null then jsonb_build_object(
      'name', v_use.rubric ->> 'name', 'scoring', v_use.rubric ->> 'scoring', 'order', v_use.rubric ->> 'order',
      'sets_score', v_use.sets_score, 'show_total', v_use.show_total, 'self_score', v_use.self_score) end;
    perform private.change_hand_in_rubric(v_item.id, v_was, v_item.points, v_use, coalesce(p_settings -> 'rubric_use' ->> 'regrade', 'keep') = 'redo');
  end if;
  update public.hand_ins h
     set title = v_item.title, instructions = v_item.instructions, instructions_html = v_item.instructions_html, points = v_item.points,
         rubric = v_item.rubric, rubric_look = v_item.rubric_look, photo_sharpness = v_item.photo_sharpness, file_types = v_item.file_types, group_set_id = v_item.group_set_id, updated_at = now()
   where h.id = v_item.id;
  return jsonb_build_object('title', v_item.title, 'instructions', v_item.instructions, 'instructions_html', v_item.instructions_html, 'points', v_item.points,
                            'rubric', v_item.rubric, 'photo_sharpness', coalesce(v_item.photo_sharpness, 'class'),
                            'file_types', to_jsonb(v_item.file_types), 'group_set_id', v_item.group_set_id)
         || case when v_rich then jsonb_build_object('rubric_use', case when v_use.hand_in_id is not null then to_jsonb(v_use) end) else '{}'::jsonb end;
end;
$function$;

create or replace function public.hand_in_work(p_assignment_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid     uuid := private.require_role('student');
  v_ha      public.hand_in_assignments;
  v_count   integer;
  v_version integer;
  v_due     timestamptz;
  v_id      uuid;
  v_late    boolean;
  v_preview text;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  -- Two people in a group may press the button at once.
  if exists (select 1 from public.hand_ins h where h.id = v_ha.hand_in_id and h.group_set_id is not null) then
    perform pg_advisory_xact_lock(hashtextextended('hand_in_group:' || v_ha.id::text, 0));
  end if;
  select count(*)::int into v_count from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  if v_count = 0 then
    raise exception 'mastery_lab: add your work first' using errcode = '22023';
  end if;
  select coalesce(max(v.version), 0) + 1 into v_version from public.hand_in_versions v
   where v.assignment_id = v_ha.id and v.student_id = v_uid;
  if v_version > 100 then
    raise exception 'mastery_lab: this has been handed in too many times' using errcode = '22023';
  end if;
  v_due := private.hand_in_due_at(v_ha.id, v_uid);
  v_late := v_due is not null and now() > v_due;
  select coalesce(p.thumb_path, case when p.kind = 'image' then p.path end) into v_preview
    from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null
   order by p.position limit 1;
  insert into public.hand_in_versions (assignment_id, class_id, teacher_id, student_id, version, due_at, late, page_count, preview_path)
  values (v_ha.id, v_ha.class_id, v_ha.teacher_id, v_uid, v_version, v_due, v_late, v_count, v_preview)
  returning id into v_id;
  update public.hand_in_pages p set version_id = v_id
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  perform private.share_hand_in(v_id);
  return jsonb_build_object('version_id', v_id, 'version', v_version, 'late', v_late, 'page_count', v_count,
                            'handed_in_at', now());
end;
$function$;

-- A teammate's files, through the pages that show them.

create or replace function private.can_read_hand_in(p_name text)
 returns boolean
 language sql
 stable security definer cost 5000
 set search_path = ''
as $function$
  select (select auth.uid()) is not null and (
    split_part(p_name, '/', 1) = (select auth.uid())::text
    or exists (select 1 from public.test_students ts
                where ts.teacher_id = (select auth.uid()) and ts.student_id::text = split_part(p_name, '/', 1))
    or exists (select 1 from public.hand_in_assignments ha
                where ha.id = private.hand_in_path_assignment(p_name) and ha.teacher_id = (select auth.uid()))
    or exists (select 1 from public.hand_in_pages p
                where p.assignment_id = private.hand_in_path_assignment(p_name) and p.student_id = (select auth.uid())
                  and p_name in (p.path, p.thumb_path, p.original_path))
    or exists (select 1 from public.hand_in_versions v
                where v.assignment_id = private.hand_in_path_assignment(p_name) and v.student_id = (select auth.uid()) and v.pdf_path = p_name)
    or (split_part(p_name, '/', 3) = 'answers' and exists (
          select 1 from public.assessment_attempts at join public.assessment_assignments aa on aa.id = at.assignment_id
           where at.id = private.hand_in_path_assignment(p_name) and aa.teacher_id = (select auth.uid()))));
$function$;

create or replace function public.begin_hand_in_stitch(p_version_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v public.hand_in_versions;
begin
  perform private.require_user();
  v := private.hand_in_version_for_stitch(p_version_id);
  if v.source_version_id is not null or v.stitch_status = 'done' or v.stitch_tries >= 5 then
    return null;
  end if;
  update public.hand_in_versions x set stitch_tries = x.stitch_tries + 1 where x.id = v.id;
  return v.stitch_tries + 1;
end;
$function$;

create or replace function public.finish_hand_in_stitch(p_version_id uuid, p_ok boolean, p_pdf_path text, p_ms integer)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v public.hand_in_versions;
begin
  perform private.require_user();
  v := private.hand_in_version_for_stitch(p_version_id);
  if v.source_version_id is not null or v.stitch_status = 'done' then
    return;
  end if;
  if p_ok then
    if p_pdf_path is null or p_pdf_path !~ ('^' || private.hand_in_version_folder(v) || 'handin-[0-9]+\.pdf$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = p_pdf_path) then
      raise exception 'mastery_lab: the PDF isn''t there' using errcode = '22023';
    end if;
    update public.hand_in_versions x
       set stitch_status = 'done', pdf_path = p_pdf_path, stitched_at = now(), stitch_ms = greatest(p_ms, 0)
     where x.id = v.id;
  else
    update public.hand_in_versions x set stitch_status = 'failed' where x.id = v.id;
  end if;
end;
$function$;

-- Whichever of the group's copies is opened, the group's work is what's marked and scored.

create or replace function private.hand_in_version_for_grading(p_version_id uuid)
 returns hand_in_versions
 language plpgsql
 stable
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('teacher');
  v     public.hand_in_versions;
begin
  select * into v from public.hand_in_versions hv where hv.id = p_version_id;
  if v.id is null or not exists (select 1 from public.classes c where c.id = v.class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if v.source_version_id is not null then
    select * into v from public.hand_in_versions hv where hv.id = v.source_version_id;
  end if;
  return v;
end;
$function$;

-- A group's hand-in is one thing to grade.

create or replace function public.work_to_grade()
 returns TABLE(course_id uuid, class_id uuid, period text, course_name text, hand_in_id uuid, assessment_id uuid, activity_id uuid, title text, waiting integer, late integer, again integer, oldest_at timestamp with time zone, handed_in_at timestamp with time zone[])
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(distinct coalesce(v.source_version_id, v.id))::int,
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and (g.total is not null or g.graded_at is not null)
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(distinct v.handed_in_at order by v.handed_in_at desc)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where ha.teacher_id = v_uid
       and ha.archived_at is null
       -- The newest version, not graded yet, or to grade again with a new rubric.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and (g.total is not null or g.graded_at is not null) and g.regrade is null)
       and private.is_given(ha.id, v.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at),
           array_agg(at.submitted_at order by at.submitted_at desc)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and at.teacher_id = v_uid
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and private.is_given(aa.id, at.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
     order by 12, 2, 5, 6;
end;
$function$;

-- A student's own score, and the comments on the group's pages.

create or replace function public.my_hand_in_feedback(p_assignment_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
begin
  return coalesce((
    select jsonb_agg(
             case when private.hand_in_released(v.id) then jsonb_build_object(
               'version_id', v.id,
               'version', v.version,
               'released', true,
               'total', coalesce(case when g.total is not null then g.member_total end, g.total),
               'points', coalesce(g.out_of, h.points),
               'rubric', (select coalesce(jsonb_agg(jsonb_build_object('title', r.rubric_row ->> 'title',
                                                                       'points', (r.rubric_row ->> 'points')::numeric,
                                                                       'earned', g.rubric_points -> (r.n::integer - 1))
                                                    order by r.n), '[]'::jsonb)
                            from jsonb_array_elements(case when w.used is null then '[]'::jsonb else w.used #> '{rubric,rows}' end) with ordinality r(rubric_row, n)
                           where r.rubric_row ->> 'kind' is distinct from 'note'),
               -- The rubric it was graded with, row by row.
               'detail', w.used || jsonb_build_object('earned', g.rubric_points, 'comments', g.rubric_comments),
               'note', g.note,
               'graded_at', g.graded_at,
               'marks', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'page', m.page, 'kind', m.kind,
                                                                      'color', m.color, 'shape', m.shape,
                                                                      'body', m.body, 'number', m.number)
                                                   order by m.page, m.created_at), '[]'::jsonb)
                           from public.hand_in_marks m where m.version_id = coalesce(v.source_version_id, v.id)))
             else jsonb_build_object('version_id', v.id, 'version', v.version, 'released', false) end
             order by v.version desc)
      from public.hand_in_versions v
      join public.hand_in_assignments ha on ha.id = v.assignment_id
      join public.hand_ins h on h.id = ha.hand_in_id
      left join public.hand_in_grades g on g.version_id = v.id
      cross join lateral (select private.graded_with(g, h.id) as used) w
     where v.assignment_id = p_assignment_id and v.student_id = v_uid), '[]'::jsonb);
end;
$function$;

create or replace function public.my_scores()
 returns TABLE(kind text, assignment_id uuid, title text, test_kind text, course_id uuid, course_name text, teacher text, at timestamp with time zone, has_note boolean)
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.kind, x.id, x.title, x.test_kind, x.course_id, x.course_name, x.teacher, x.at, x.has_note
    from (
      -- Quizzes and tests, exactly as my_new_results finds them.
      select 'test'::text as kind, aa.id, t.title, t.kind::text as test_kind, co.id as course_id, co.name as course_name, tp.display_name as teacher,
             greatest(at.submitted_at,
                      (select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id), least(
               aa.results_released_at,
               case when aa.results_release = 'on_submit' then at.submitted_at end,
               case when aa.results_release = 'after_close'
                    then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end)) as at,
             exists (select 1 from public.assessment_answer_grades g where g.attempt_id = at.id and btrim(coalesce(g.comment, '')) <> '') as has_note
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        cross join lateral (select private.test_counted_attempt(aa.id, v_uid) as id) cnt
        join public.assessment_attempts at on at.id = cnt.id
       where ce.student_id = v_uid and ce.status = 'active' and private.is_given(aa.id, v_uid) and private.results_released(cnt.id)
      union all
      select 'handin', ha.id, h.title, case when g.total is null then 'feedback' end, co.id, co.name, tp.display_name,
             greatest(g.graded_at, ha.results_released_at,
                      case when private.hand_in_release_of(ha.hand_in_id) = 'after_close' and ha.results_released_at is null
                           then coalesce(private.hand_in_close_at(ha.id, v_uid), private.hand_in_due_at(ha.id, v_uid)) end),
             g.total is not null and (btrim(coalesce(g.note, '')) <> '' or exists (select 1 from jsonb_array_elements_text(g.rubric_comments) t where t.value <> '')
                                      or exists (select 1 from public.hand_in_marks m where m.version_id = coalesce(v.source_version_id, v.id)))
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = v_uid
        join public.hand_in_grades g on g.version_id = v.id and (g.total is not null or g.graded_at is not null)
       where ce.student_id = v_uid and ce.status = 'active' and private.is_given(ha.id, v_uid) and private.hand_in_released(v.id)
         and not exists (select 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_uid and n.version > v.version
                            and private.hand_in_released(n.id))
    ) x
   where x.at > now() - interval '14 days' and x.at <= now()
   order by x.at desc, x.id
   limit 50;
end;
$function$;

create or replace function public.observer_hand_in_rubric(p_student_id uuid, p_course_id uuid, p_assignment_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
begin
  perform private.require_user();
  return (
    select private.graded_with(g, ha.hand_in_id)
           || jsonb_build_object('total', coalesce(case when g.total is not null then g.member_total end, g.total), 'points', coalesce(g.out_of, h.points), 'earned', g.rubric_points, 'comments', g.rubric_comments)
      from public.hand_in_assignments ha
      join public.hand_ins h on h.id = ha.hand_in_id
      join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = p_student_id
      join public.hand_in_grades g on g.version_id = v.id
     where ha.id = p_assignment_id and ha.class_id = any (private.family_periods(p_student_id, p_course_id)) and private.hand_in_released(v.id)
     order by v.version desc limit 1);
end;
$function$;

create or replace view public.hand_in_gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT ha.id AS hand_in_assignment_id,
            ha.teacher_id,
            c.course_id,
            ha.class_id,
            act.id AS activity_id,
            ha.hand_in_id,
            act.unit_id,
            act."position" AS activity_position,
            h.points,
            ha.opens_at,
            ha.due_at AS class_due_at,
            private.hand_in_due_at(ha.id, ce.student_id) AS effective_due_at,
            ((ha.archived_at IS NULL) AND (h.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
            private.late_policy(c.course_id) AS policy,
            (ew.student_id IS NOT NULL) AS is_excused
           FROM ((((((public.hand_in_assignments ha
             JOIN public.classes c ON ((c.id = ha.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.hand_ins h ON ((h.id = ha.hand_in_id)))
             JOIN public.activities act ON ((act.hand_in_id = h.id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = ha.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(ha.id, ce.student_id) AND (ha.teacher_id = ( SELECT auth.uid() AS uid)))
        ), versions AS (
         SELECT cells.hand_in_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.hand_in_id,
            cells.unit_id,
            cells.activity_position,
            cells.points,
            cells.opens_at,
            cells.class_due_at,
            cells.effective_due_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.policy,
            cells.is_excused,
            lv.id AS version_id,
            lv.version,
            lv.handed_in_at,
            lv.late AS latest_late,
            gv.id AS graded_version_id,
            gv.version AS graded_version,
            gv.handed_in_at AS graded_handed_in_at,
            gv.late AS graded_late,
            gv.due_at AS graded_due_at,
            gv.total,
            COALESCE(gv.out_of, cells.points) AS score_points,
            ((lg.total IS NOT NULL) OR (lg.graded_at IS NOT NULL)) AS latest_graded,
            (lg.regrade IS NOT NULL) AS grade_again,
            ((cells.effective_due_at IS NOT NULL) AND (now() > cells.effective_due_at)) AS past_due
           FROM (((cells
             LEFT JOIN LATERAL ( SELECT v.id,
                    v.assignment_id,
                    v.class_id,
                    v.teacher_id,
                    v.student_id,
                    v.version,
                    v.handed_in_at,
                    v.due_at,
                    v.late,
                    v.page_count,
                    v.pdf_path,
                    v.preview_path,
                    v.stitch_status,
                    v.stitch_tries,
                    v.stitched_at,
                    v.stitch_ms
                   FROM public.hand_in_versions v
                  WHERE ((v.assignment_id = cells.hand_in_assignment_id) AND (v.student_id = cells.student_id))
                  ORDER BY v.version DESC
                 LIMIT 1) lv ON (true))
             LEFT JOIN LATERAL ( SELECT v.id,
                    v.version,
                    v.handed_in_at,
                    v.late,
                    v.due_at,
                    coalesce(g.member_total, g.total) as total,
                    g.out_of
                   FROM (public.hand_in_versions v
                     JOIN public.hand_in_grades g ON (((g.version_id = v.id) AND (g.total IS NOT NULL))))
                  WHERE ((v.assignment_id = cells.hand_in_assignment_id) AND (v.student_id = cells.student_id))
                  ORDER BY v.version DESC
                 LIMIT 1) gv ON (true))
             LEFT JOIN public.hand_in_grades lg ON ((lg.version_id = lv.id)))
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = cells.class_id) AND (ev.student_id = cells.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= COALESCE(cells.effective_due_at, 'infinity'::timestamp with time zone)) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= cells.opens_at))))
        ), pct AS (
         SELECT versions.hand_in_assignment_id,
            versions.teacher_id,
            versions.course_id,
            versions.class_id,
            versions.activity_id,
            versions.hand_in_id,
            versions.unit_id,
            versions.activity_position,
            versions.points,
            versions.opens_at,
            versions.class_due_at,
            versions.effective_due_at,
            versions.live,
            versions.student_id,
            versions.enrollment_status,
            versions.policy,
            versions.is_excused,
            versions.version_id,
            versions.version,
            versions.handed_in_at,
            versions.latest_late,
            versions.graded_version_id,
            versions.graded_version,
            versions.graded_handed_in_at,
            versions.graded_late,
            versions.graded_due_at,
            versions.total,
            versions.score_points,
            versions.latest_graded,
            versions.grade_again,
            versions.past_due,
                CASE
                    WHEN (versions.graded_version_id IS NOT NULL) THEN round(((versions.total * (100)::numeric) / versions.score_points), 2)
                    ELSE NULL::numeric
                END AS score_pct,
                CASE
                    WHEN ((versions.policy IS NOT NULL) AND versions.graded_late) THEN private.late_waived('handin'::text, versions.hand_in_assignment_id, versions.student_id)
                    ELSE false
                END AS waived
           FROM versions
        ), adjusted AS (
         SELECT pct.hand_in_assignment_id,
            pct.teacher_id,
            pct.course_id,
            pct.class_id,
            pct.activity_id,
            pct.hand_in_id,
            pct.unit_id,
            pct.activity_position,
            pct.points,
            pct.opens_at,
            pct.class_due_at,
            pct.effective_due_at,
            pct.live,
            pct.student_id,
            pct.enrollment_status,
            pct.policy,
            pct.is_excused,
            pct.version_id,
            pct.version,
            pct.handed_in_at,
            pct.latest_late,
            pct.graded_version_id,
            pct.graded_version,
            pct.graded_handed_in_at,
            pct.graded_late,
            pct.graded_due_at,
            pct.total,
            pct.score_points,
            pct.latest_graded,
            pct.grade_again,
            pct.past_due,
            pct.score_pct,
            pct.waived,
                CASE
                    WHEN (pct.graded_late AND (pct.policy IS NOT NULL)) THEN private.late_score(pct.policy, pct.score_pct,
                    CASE
                        WHEN pct.waived THEN (0)::numeric
                        ELSE private.late_points(pct.policy, pct.graded_due_at, pct.graded_handed_in_at)
                    END)
                    ELSE pct.score_pct
                END AS late_adj
           FROM pct
        )
 SELECT hand_in_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    hand_in_id,
    unit_id,
    activity_position,
    true AS graded,
    opens_at,
    class_due_at,
    effective_due_at,
    live,
    student_id,
    enrollment_status,
    version_id,
    version,
    handed_in_at,
    graded_version_id,
    graded_version,
    total AS points_earned,
    score_points AS points_possible,
    score_pct,
    past_due,
    ((NOT is_excused) AND (version_id IS NOT NULL) AND ((latest_graded IS NOT TRUE) OR grade_again)) AS to_grade,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN (graded_version_id IS NOT NULL) THEN
            CASE
                WHEN graded_late THEN 'late'::text
                ELSE 'graded'::text
            END
            WHEN (version_id IS NOT NULL) THEN
            CASE
                WHEN latest_late THEN 'late_score_pending'::text
                ELSE 'score_pending'::text
            END
            WHEN past_due THEN 'missing'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN is_excused THEN NULL::numeric
            WHEN (graded_version_id IS NOT NULL) THEN late_adj
            WHEN ((version_id IS NULL) AND past_due) THEN private.missing_grade(policy)
            ELSE NULL::numeric
        END AS grade_pct,
        CASE
            WHEN ((NOT is_excused) AND (policy IS NULL) AND graded_late) THEN score_pct
            ELSE NULL::numeric
        END AS late_pct,
    ((NOT is_excused) AND COALESCE(graded_late, false)) AS late,
        CASE
            WHEN ((NOT is_excused) AND (graded_version_id IS NOT NULL) AND (policy IS NOT NULL)) THEN (score_pct - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    waived AS late_waived,
    is_excused AS excused,
    (policy IS NOT NULL) AS policy_on,
        CASE
            WHEN is_excused THEN 'none'::text
            WHEN (graded_version_id IS NOT NULL) THEN
            CASE
                WHEN graded_late THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN ((version_id IS NULL) AND past_due) THEN 'missing'::text
            ELSE 'none'::text
        END AS late_policy_status,
    false AS locked
   FROM adjusted;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke all on function
  private.hand_in_group(uuid, uuid), private.share_hand_in(uuid), private.tg_share_stitch(), private.tg_share_grade(), private.tg_member_score_worth()
  from public, anon, authenticated, service_role;
revoke all on function public.my_hand_in_group(uuid), public.set_group_member_score(uuid, uuid, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.my_hand_in_group(uuid), public.set_group_member_score(uuid, uuid, numeric) to authenticated;
