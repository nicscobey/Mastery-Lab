-- Pinned class resources and the Syllabus tab (docs/resources-design.md §4;
-- queue R4).
--
-- 1. A resource can be pinned to the top of its class page (a supply list,
--    a lab safety contract). Pinning doesn't change who can read it: still
--    its teacher, and students once it's visible.
-- 2. Every class has a syllabus: the teacher's own text (Full editor) and
--    blocks STEMwise fills in from the class's settings, never typed twice:
--    grade categories and weights, the late and missing work policy, and
--    (optionally) the list of units. They're read live, so they change when
--    the settings do. Draft until the teacher shows it to students.
--
-- Nothing existing changes: no resource is pinned and no class has a
-- syllabus until a teacher makes one.

-- ---------------------------------------------------------------------------
-- 1. Pinned resources
-- ---------------------------------------------------------------------------

alter table public.resources add column pinned_at timestamptz;

create function public.set_resource_pinned(p_resource_id uuid, p_pinned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_resource(p_resource_id, v_uid);
  if p_pinned is null then
    raise exception 'mastery_lab: say whether to pin it' using errcode = '22023';
  end if;
  update public.resources r
     set pinned_at = case when p_pinned then coalesce(r.pinned_at, now()) end,
         updated_at = now()
   where r.id = p_resource_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The syllabus
-- ---------------------------------------------------------------------------

create table public.course_syllabi (
  id            uuid primary key default gen_random_uuid(),
  course_id     uuid not null unique references public.courses (id) on delete cascade,
  teacher_id    uuid not null references public.profiles (id) on delete restrict,
  body_html     text not null default '' check (char_length(body_html) <= 500000),
  body_text     text not null default '' check (char_length(body_text) <= 200000),
  visible       boolean not null default false,
  show_grading  boolean not null default true,
  show_late     boolean not null default true,
  show_units    boolean not null default false,
  updated_at    timestamptz not null default now()
);
create trigger course_syllabi_immutable
  before update on public.course_syllabi
  for each row execute function private.tg_immutable_columns('id', 'course_id', 'teacher_id');

alter table public.course_syllabi enable row level security;

-- Its teacher; a student of the class once it's shown.
create function private.can_read_syllabus(p_syllabus_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.course_syllabi s
                  where s.id = p_syllabus_id
                    and (s.teacher_id = (select auth.uid())
                         or (s.visible and private.is_course_student(s.course_id))));
$$;

create policy course_syllabi_select on public.course_syllabi
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_syllabus(id));

revoke all on table public.course_syllabi from public, anon, authenticated, service_role;
grant select on table public.course_syllabi to authenticated;

-- Files and pictures in it (R2) follow it.
alter table public.content_file_uses drop constraint content_file_uses_item_kind_check;
alter table public.content_file_uses add constraint content_file_uses_item_kind_check
  check (item_kind in ('review', 'assessment', 'resource', 'syllabus'));

create or replace function private.can_see_content_item(p_kind text, p_item_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select case p_kind
    when 'review' then private.can_read_review(p_item_id)
    when 'assessment' then exists (select 1 from public.assessments a
                                    where a.id = p_item_id
                                      and (a.teacher_id = (select auth.uid())
                                           or (a.archived_at is null and private.can_read_test(a.id))))
    when 'resource' then private.can_read_resource(p_item_id)
    when 'syllabus' then private.can_read_syllabus(p_item_id)
    else false
  end;
$$;

create trigger course_syllabi_content_file_uses after insert or update of body_html on public.course_syllabi
  for each row execute function private.tg_content_file_uses('syllabus', 'body_html');
create trigger course_syllabi_content_file_uses_gone after delete on public.course_syllabi
  for each row execute function private.tg_content_file_uses('syllabus', 'body_html');

-- The class's syllabus row, made the first time the teacher changes it.
create function private.own_syllabus(p_course_id uuid, p_teacher_id uuid)
returns public.course_syllabi
language plpgsql
set search_path = ''
as $$
declare
  v_s public.course_syllabi;
begin
  perform private.lock_own_course(p_course_id, p_teacher_id);
  insert into public.course_syllabi (course_id, teacher_id) values (p_course_id, p_teacher_id)
  on conflict (course_id) do nothing;
  select * into v_s from public.course_syllabi s where s.course_id = p_course_id for no key update;
  return v_s;
end;
$$;

-- Saving the text (rich, sanitized by the app; and its words in plain text).
create function public.save_syllabus(p_course_id uuid, p_body_html text, p_body_text text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_s   public.course_syllabi := private.own_syllabus(p_course_id, v_uid);
  v_at  timestamptz := now();
begin
  if p_body_html is null or p_body_text is null then
    raise exception 'mastery_lab: nothing to save' using errcode = '22023';
  end if;
  if char_length(p_body_html) > 500000 or char_length(p_body_text) > 200000 then
    raise exception 'mastery_lab: the syllabus is too long to save. Move some of it into a resource' using errcode = '22023';
  end if;
  update public.course_syllabi s
     set body_html = p_body_html, body_text = p_body_text, updated_at = v_at
   where s.id = v_s.id;
  return v_at;
end;
$$;

-- Show to students / Back to draft, and which filled-in blocks it shows. Null keeps that one.
create function public.set_syllabus_options(
  p_course_id uuid, p_visible boolean, p_show_grading boolean, p_show_late boolean, p_show_units boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_s   public.course_syllabi := private.own_syllabus(p_course_id, v_uid);
begin
  update public.course_syllabi s
     set visible      = coalesce(p_visible, s.visible),
         show_grading = coalesce(p_show_grading, s.show_grading),
         show_late    = coalesce(p_show_late, s.show_late),
         show_units   = coalesce(p_show_units, s.show_units),
         updated_at   = now()
   where s.id = v_s.id;
end;
$$;

-- What the Syllabus tab shows, with the filled-in blocks read now from the
-- class's settings. Its teacher always (a class with no syllabus yet gives
-- the defaults); a student of the class only once it's shown (else null);
-- anyone else is refused. Grade weights and the late policy are the ones
-- grading uses (the applied policy, never a draft).
create function public.syllabus_of(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_course  public.courses;
  v_s       public.course_syllabi;
  v_lp      public.course_late_policy;
  v_teacher boolean;
begin
  select * into v_course from public.courses c where c.id = p_course_id;
  if v_uid is null or v_course.id is null then
    perform private.deny();
  end if;
  v_teacher := v_course.teacher_id = v_uid;
  if not v_teacher and not private.is_course_student(p_course_id) then
    perform private.deny();
  end if;
  select * into v_s from public.course_syllabi s where s.course_id = p_course_id;
  if not v_teacher and (v_s.id is null or not v_s.visible) then
    return null;
  end if;
  select * into v_lp from public.course_late_policy lp where lp.course_id = p_course_id;
  return jsonb_build_object(
    'id', v_s.id,
    'body_html', coalesce(v_s.body_html, ''),
    'visible', coalesce(v_s.visible, false),
    'show_grading', coalesce(v_s.show_grading, true),
    'show_late', coalesce(v_s.show_late, true),
    'show_units', coalesce(v_s.show_units, false),
    'updated_at', v_s.updated_at,
    'weighted', v_course.weighted_categories,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'weight', g.weight) order by g.position, g.id)
                              from public.gradebook_categories g where g.course_id = p_course_id), '[]'::jsonb),
    'late', case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end,
    'units', coalesce((select jsonb_agg(u.title order by u.position, u.id)
                         from public.units u where u.course_id = p_course_id), '[]'::jsonb));
end;
$$;

revoke all on function public.set_resource_pinned(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function private.can_read_syllabus(uuid) from public, anon, authenticated, service_role;
revoke all on function private.own_syllabus(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.save_syllabus(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.set_syllabus_options(uuid, boolean, boolean, boolean, boolean) from public, anon, authenticated, service_role;
revoke all on function public.syllabus_of(uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_resource_pinned(uuid, boolean) to authenticated;
grant execute on function private.can_read_syllabus(uuid) to authenticated;
grant execute on function public.save_syllabus(uuid, text, text) to authenticated;
grant execute on function public.set_syllabus_options(uuid, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.syllabus_of(uuid) to authenticated;
