-- =============================================================================
-- Home, class news and the News list (docs/home-news-design.md).
--
-- New here:
--
--   public.class_posts             a teacher's post ("Bring goggles on Friday"): a draft,
--                                  scheduled, showing, or earlier
--   public.class_post_periods      the periods it's for (of any of the teacher's classes)
--   public.class_post_seen         the students who opened or dismissed it
--   public.news_state              one person's News: read up to when, which lines they
--                                  opened, which kinds they turned off, and a teacher's
--                                  "Show who has seen each post"
--   public.home_dismissals         what a person dismissed from Home, to put back
--
--   save_class_post, stop_class_post, delete_class_post, teacher_class_posts,
--   class_post_unseen, my_class_news, see_class_posts, unsee_class_post,
--   family_class_news
--   read_all_news, open_news, save_news_choices, set_show_seen
--   dismiss_student_from_home, dismiss_from_home, put_back_on_home
--   teacher_day, teacher_dated_work, teacher_news_events, my_scores
--   work_to_grade                  as before, plus when each one was handed in
--
-- Students and their observers never read the class news tables: only these
-- functions, which return posts that have appeared in a period the student is
-- in now. A teacher is told who has seen a post only while their switch is on.
-- Putting a student back on Home takes back exactly the "Dismiss" rows that
-- one press made, and nothing else (the append-only rule allows it only there).
--
-- Nothing about work, scores or grades changes. The database can (and must)
-- go live before the code: the old code works with it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Class news: tables
-- -----------------------------------------------------------------------------

create table public.class_posts (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  title       text not null default '' check (char_length(title) <= 200),
  body_html   text not null default '' check (char_length(body_html) <= 500000),
  -- Null: a draft. In the future: scheduled.
  appears_at  timestamptz,
  -- When it leaves Home: this many days after it appears, or when the class
  -- moves on from its current unit. It stays in All class news either way.
  shows_for   text not null default '7' check (shows_for in ('1', '7', '14', 'unit')),
  ends_at     timestamptz,
  -- "Stop showing".
  stopped_at  timestamptz,
  -- The title or message changed after it appeared: it's new again.
  changed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint class_posts_id_teacher_key unique (id, teacher_id),
  constraint class_posts_draft check (appears_at is not null or (ends_at is null and stopped_at is null and changed_at is null)),
  constraint class_posts_title_shown check (appears_at is null or btrim(title) <> '')
);
create index class_posts_teacher_idx on public.class_posts (teacher_id, appears_at desc);
create trigger class_posts_immutable
  before update on public.class_posts
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

create table public.class_post_periods (
  post_id        uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  -- Shown until the end of the unit, and the class moved on.
  unit_ended_at  timestamptz,
  primary key (post_id, class_id),
  constraint class_post_periods_post_fk foreign key (post_id, teacher_id) references public.class_posts (id, teacher_id) on delete cascade,
  constraint class_post_periods_class_fk foreign key (class_id, teacher_id) references public.classes (id, teacher_id) on delete cascade
);
create index class_post_periods_class_idx on public.class_post_periods (class_id);

create table public.class_post_seen (
  post_id     uuid not null references public.class_posts (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  seen_at     timestamptz not null default clock_timestamp(),
  primary key (post_id, student_id)
);
create index class_post_seen_student_idx on public.class_post_seen (student_id);

alter table public.class_posts enable row level security;
alter table public.class_post_periods enable row level security;
alter table public.class_post_seen enable row level security;
create policy class_posts_select on public.class_posts
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy class_post_periods_select on public.class_post_periods
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy class_post_seen_select on public.class_post_seen
  for select to authenticated using (student_id = (select auth.uid()));
create policy leave_out_test_student on public.class_post_seen as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
revoke all on public.class_posts, public.class_post_periods, public.class_post_seen from public, anon, authenticated, service_role;
grant select on public.class_posts, public.class_post_periods, public.class_post_seen to authenticated;

-- "Until the end of the unit": the class's current unit changed.
create function private.tg_unit_moved_on()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.class_post_periods pp
     set unit_ended_at = now()
    from public.class_posts p, public.classes c
   where p.id = pp.post_id and c.id = pp.class_id and c.course_id = new.id
     and p.shows_for = 'unit' and p.appears_at <= now() and pp.unit_ended_at is null;
  return new;
end;
$$;
create trigger courses_unit_moved_on
  after update of current_unit_id on public.courses
  for each row when (old.current_unit_id is distinct from new.current_unit_id)
  execute function private.tg_unit_moved_on();

-- -----------------------------------------------------------------------------
-- 2. Files and pictures in a post
-- -----------------------------------------------------------------------------

alter table public.content_file_uses drop constraint content_file_uses_item_kind_check;
alter table public.content_file_uses add constraint content_file_uses_item_kind_check
  check (item_kind in ('review', 'assessment', 'resource', 'syllabus', 'note', 'hand_in', 'post'));
create trigger class_posts_content_file_uses after insert or update of body_html on public.class_posts
  for each row execute function private.tg_content_file_uses('post', 'body_html');
create trigger class_posts_content_file_uses_gone after delete on public.class_posts
  for each row execute function private.tg_content_file_uses('post', 'body_html');

-- Its teacher; a student in one of its periods once it has appeared; or that
-- student's observer. Asked only inside can_see_content_item.
create function private.can_read_post(p_post_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.class_posts p where p.id = p_post_id and p.teacher_id = (select auth.uid()))
      or exists (
        select 1 from public.class_posts p
          join public.class_post_periods pp on pp.post_id = p.id
          join public.classes c on c.id = pp.class_id and c.archived_at is null
          join public.class_enrollments ce on ce.class_id = pp.class_id and ce.status = 'active'
         where p.id = p_post_id and p.appears_at <= now()
           and (ce.student_id = (select auth.uid())
                or (private.user_has_role((select auth.uid()), 'parent')
                    and exists (select 1 from public.parent_links l
                                 where l.parent_id = (select auth.uid()) and l.student_id = ce.student_id))));
$$;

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
    when 'resource' then private.can_read_resource(p_item_id) or private.family_can_read('resource', p_item_id)
    when 'syllabus' then private.can_read_syllabus(p_item_id) or private.family_can_read('syllabus', p_item_id)
    when 'note' then private.can_read_note(p_item_id) or private.family_can_read('note', p_item_id)
    -- The hand-in's teacher, or a student who can see it (opened, in an active period, its unit shown).
    when 'hand_in' then exists (select 1 from public.hand_ins h
                                 where h.id = p_item_id
                                   and (h.teacher_id = (select auth.uid()) or private.can_see_hand_in(h.id)))
    when 'post' then private.can_read_post(p_item_id)
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Class news: writing it
-- -----------------------------------------------------------------------------

-- Adds or changes a post, all at once. p_when: 'draft', 'now', 'later' (at
-- p_appears_at) or 'keep' (a post that has appeared stays as it is).
create function public.save_class_post(
  p_id uuid, p_title text, p_body_html text, p_class_ids uuid[], p_when text, p_appears_at timestamptz, p_shows_for text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_old   public.class_posts;
  v_at    timestamptz;
  v_id    uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_live  boolean;
begin
  if p_when is null or p_when not in ('draft', 'now', 'later', 'keep') or p_shows_for is null or p_shows_for not in ('1', '7', '14', 'unit') then
    raise exception 'mastery_lab: unknown choice for the post' using errcode = '22023';
  end if;
  if char_length(v_title) > 200 then
    raise exception 'mastery_lab: the title can be up to 200 characters' using errcode = '22023';
  end if;
  if p_when <> 'draft' and v_title = '' then
    raise exception 'mastery_lab: add a title' using errcode = '22023';
  end if;
  if p_class_ids is null or cardinality(p_class_ids) = 0 then
    raise exception 'mastery_lab: choose at least one period' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_class_ids) x(id)
              where not exists (select 1 from public.classes c where c.id = x.id and c.teacher_id = v_uid and c.archived_at is null)) then
    perform private.deny();
  end if;
  if p_id is not null then
    select * into v_old from public.class_posts p where p.id = p_id and p.teacher_id = v_uid for update;
    if v_old.id is null then
      perform private.deny();
    end if;
  end if;
  v_live := coalesce(v_old.appears_at <= now(), false);
  if v_live and p_when <> 'keep' then
    raise exception 'mastery_lab: this post is already showing' using errcode = '22023';
  end if;
  if not v_live and p_when = 'keep' then
    raise exception 'mastery_lab: this post isn''t showing yet' using errcode = '22023';
  end if;
  if p_when = 'later' and (p_appears_at is null or p_appears_at <= now()) then
    raise exception 'mastery_lab: choose a time that hasn''t passed' using errcode = '22023';
  end if;
  v_at := case p_when when 'now' then now() when 'later' then p_appears_at when 'keep' then v_old.appears_at end;

  if p_id is null then
    insert into public.class_posts (teacher_id, title, body_html, appears_at, shows_for, ends_at)
    values (v_uid, v_title, coalesce(p_body_html, ''), v_at, p_shows_for,
            case when v_at is not null and p_shows_for <> 'unit' then v_at + p_shows_for::int * interval '1 day' end)
    returning id into v_id;
  else
    v_id := p_id;
    update public.class_posts p
       set title = v_title, body_html = coalesce(p_body_html, ''), appears_at = v_at, shows_for = p_shows_for,
           ends_at = case when v_at is not null and p_shows_for <> 'unit' then v_at + p_shows_for::int * interval '1 day' end,
           changed_at = case when v_live and (p.title, p.body_html) is distinct from (v_title, coalesce(p_body_html, '')) then now() else p.changed_at end,
           updated_at = now()
     where p.id = p_id;
    delete from public.class_post_periods pp where pp.post_id = p_id and pp.class_id <> all (p_class_ids);
  end if;
  insert into public.class_post_periods (post_id, class_id, teacher_id)
  select distinct v_id, x.id, v_uid from unnest(p_class_ids) x(id)
  on conflict do nothing;
  return v_id;
end;
$$;

-- "Stop showing", and back (Undo).
create function public.stop_class_post(p_id uuid, p_stop boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  update public.class_posts p
     set stopped_at = case when p_stop then coalesce(p.stopped_at, now()) end, updated_at = now()
   where p.id = p_id and p.teacher_id = v_uid and p.appears_at <= now();
  if not found then
    perform private.deny();
  end if;
end;
$$;

create function public.delete_class_post(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  delete from public.class_posts p where p.id = p_id and p.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- Whether a post is on Home in a period now.
create function private.post_showing(p public.class_posts, p_unit_ended_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p.appears_at <= now() and p.stopped_at is null and coalesce(p.ends_at > now(), true) and p_unit_ended_at is null;
$$;

-- A teacher's posts, newest first, with how many have seen each one only
-- while their switch is on. The Test student is never counted.
create function public.teacher_class_posts()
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
             'periods', (select jsonb_agg(jsonb_build_object('class_id', c.id, 'course_id', c.course_id, 'course', co.name,
                                                             'period', coalesce(nullif(btrim(c.section), ''), c.name))
                                          order by co.name, c.section, c.id)
                           from public.class_post_periods pp join public.classes c on c.id = pp.class_id join public.courses co on co.id = c.course_id
                          where pp.post_id = p.id),
             'students', case when v_seen and p.appears_at <= now() then st.students end,
             'seen', case when v_seen and p.appears_at <= now() then st.seen end)
             order by coalesce(p.appears_at, p.updated_at) desc, p.id)
      from (select * from public.class_posts x where x.teacher_id = v_uid order by coalesce(x.appears_at, x.updated_at) desc limit 200) p
      left join lateral (
        select count(distinct ce.student_id)::int as students,
               count(distinct ce.student_id) filter (where s.seen_at >= coalesce(p.changed_at, p.appears_at))::int as seen
          from public.class_post_periods pp
          join public.class_enrollments ce on ce.class_id = pp.class_id and ce.status = 'active' and not private.is_test_student(ce.student_id)
          left join public.class_post_seen s on s.post_id = p.id and s.student_id = ce.student_id
         where v_seen and pp.post_id = p.id) st on true), '[]'::jsonb));
end;
$$;

-- "Who hasn't seen it", while the switch is on.
create function public.class_post_unseen(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_post public.class_posts;
begin
  select * into v_post from public.class_posts p where p.id = p_id and p.teacher_id = v_uid;
  if v_post.id is null or not exists (select 1 from public.news_state n where n.user_id = v_uid and n.show_seen) then
    perform private.deny();
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('class_id', x.class_id, 'course', x.course, 'period', x.period, 'students', x.students) order by x.course, x.period)
      from (
        select c.id as class_id, co.name as course, coalesce(nullif(btrim(c.section), ''), c.name) as period,
               jsonb_agg(jsonb_build_object('id', ce.student_id, 'name', pr.display_name) order by pr.display_name, ce.student_id) as students
          from public.class_post_periods pp
          join public.classes c on c.id = pp.class_id and c.archived_at is null
          join public.courses co on co.id = c.course_id
          join public.class_enrollments ce on ce.class_id = c.id and ce.status = 'active' and not private.is_test_student(ce.student_id)
          join public.profiles pr on pr.id = ce.student_id
         where pp.post_id = p_id
           and not exists (select 1 from public.class_post_seen s where s.post_id = p_id and s.student_id = ce.student_id
                              and s.seen_at >= coalesce(v_post.changed_at, v_post.appears_at))
         group by c.id, co.name) x), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Class news: reading it
-- -----------------------------------------------------------------------------

-- The posts that have appeared in the periods a student is in now, newest first.
create function private.student_posts(p_student_id uuid)
returns table (post_id uuid, title text, body_html text, appears_at timestamptz, changed_at timestamptz, teacher text, course_ids uuid[], course text,
               seen boolean, showing boolean)
language sql
stable
set search_path = ''
as $$
  select p.id, p.title, p.body_html, p.appears_at, p.changed_at, t.display_name,
         array_agg(distinct co.id), string_agg(distinct co.name, ', ' order by co.name),
         exists (select 1 from public.class_post_seen s
                  where s.post_id = p.id and s.student_id = p_student_id and s.seen_at >= coalesce(p.changed_at, p.appears_at)),
         bool_or(private.post_showing(p, pp.unit_ended_at))
    from public.class_enrollments ce
    join public.classes c on c.id = ce.class_id and c.archived_at is null
    join public.courses co on co.id = c.course_id
    join public.class_post_periods pp on pp.class_id = c.id
    join public.class_posts p on p.id = pp.post_id and p.appears_at <= now()
    join public.profiles t on t.id = p.teacher_id
   where ce.student_id = p_student_id and ce.status = 'active'
   group by p.id, t.display_name
   order by p.appears_at desc, p.id
   limit 200;
$$;

create function public.my_class_news()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.appears_at desc, x.post_id) from private.student_posts(v_uid) x), '[]'::jsonb);
end;
$$;

-- Opened or dismissed. Posts that aren't the student's are skipped.
create function public.see_class_posts(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if p_ids is null or cardinality(p_ids) > 200 then
    raise exception 'mastery_lab: at most 200 items at once' using errcode = '22023';
  end if;
  insert into public.class_post_seen (post_id, student_id)
  select x.post_id, v_uid from private.student_posts(v_uid) x where x.post_id = any (p_ids)
  on conflict (post_id, student_id) do update set seen_at = excluded.seen_at;
end;
$$;

-- Undo of Dismiss.
create function public.unsee_class_post(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  delete from public.class_post_seen s where s.post_id = p_id and s.student_id = v_uid;
end;
$$;

-- An observer's class news: every student they follow, each post once with
-- the names it's for.
create function public.family_class_news()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('parent');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('post_id', x.post_id, 'title', x.title, 'body_html', x.body_html, 'appears_at', x.appears_at, 'teacher', x.teacher,
                                        'course', x.course, 'showing', x.showing, 'students', x.students)
                     order by x.appears_at desc, x.post_id)
      from (
        select sp.post_id, sp.title, sp.body_html, sp.appears_at, sp.teacher, min(sp.course) as course, bool_or(sp.showing) as showing,
               jsonb_agg(jsonb_build_object('id', l.student_id, 'name', pr.display_name) order by pr.display_name, l.student_id) as students
          from public.parent_links l
          join public.profiles pr on pr.id = l.student_id
          cross join lateral private.student_posts(l.student_id) sp
         where l.parent_id = v_uid
         group by sp.post_id, sp.title, sp.body_html, sp.appears_at, sp.teacher
         order by sp.appears_at desc, sp.post_id
         limit 200) x), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. The News list: what a person has read, and what they want told
-- -----------------------------------------------------------------------------

create table public.news_state (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  -- "Mark all as read". Null: never pressed.
  read_to     timestamptz,
  -- Lines opened since then, by key.
  opened      text[] not null default '{}' check (cardinality(opened) <= 200),
  -- Kinds they turned off.
  off_kinds   text[] not null default '{}' check (off_kinds <@ array['left', 'grading', 'attention', 'calendar', 'import', 'work', 'tomorrow', 'pastdue']),
  -- A teacher's "Show who has seen each post".
  show_seen   boolean not null default false
);
alter table public.news_state enable row level security;
create policy news_state_select on public.news_state for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.news_state from public, anon, authenticated, service_role;
grant select on public.news_state to authenticated;

create function public.read_all_news()
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.news_state (user_id, read_to) values (private.require_user(), now())
  on conflict (user_id) do update set read_to = excluded.read_to, opened = '{}';
$$;

create function public.open_news(p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_key is null or char_length(p_key) not between 1 and 200 then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  insert into public.news_state as n (user_id, opened) values (v_uid, array[p_key])
  on conflict (user_id) do update
    set opened = (array_append(array_remove(n.opened, p_key), p_key))[greatest(1, cardinality(array_remove(n.opened, p_key)) - 198):];
end;
$$;

-- Class news and scores can't be turned off, so they aren't kinds here.
create function public.save_news_choices(p_off text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_off is null or not p_off <@ array['left', 'grading', 'attention', 'calendar', 'import', 'work', 'tomorrow', 'pastdue'] then
    raise exception 'mastery_lab: unknown kind of news' using errcode = '22023';
  end if;
  insert into public.news_state (user_id, off_kinds) values (v_uid, (select coalesce(array_agg(distinct x), '{}') from unnest(p_off) x))
  on conflict (user_id) do update set off_kinds = excluded.off_kinds;
end;
$$;

create function public.set_show_seen(p_on boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.news_state (user_id, show_seen) values (private.require_role('teacher'), coalesce(p_on, false))
  on conflict (user_id) do update set show_seen = excluded.show_seen;
$$;

-- -----------------------------------------------------------------------------
-- 6. "Dismiss" on Home, and "Put back"
-- -----------------------------------------------------------------------------

create table public.home_dismissals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  -- 'help' and 'check': a student in Needs attention. 'grading': an item in
  -- Needs grading. A student's own: 'score' and 'practice'.
  kind          text not null check (kind in ('help', 'check', 'grading', 'score', 'practice')),
  -- What it is, in the page's words for it (an id, or two).
  item_key      text not null check (char_length(item_key) between 1 and 200),
  -- What the Dismissed list shows.
  shown         jsonb not null default '{}'::jsonb check (octet_length(shown::text) <= 4000),
  -- 'help' and 'check': the dismissals this one press made, to take back.
  started_at    timestamptz not null default clock_timestamp(),
  dismissed_at  timestamptz not null default clock_timestamp(),
  constraint home_dismissals_one unique (user_id, kind, item_key)
);
alter table public.home_dismissals enable row level security;
create policy home_dismissals_select on public.home_dismissals for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.home_dismissals from public, anon, authenticated, service_role;
grant select on public.home_dismissals to authenticated;

-- One student in one group: everything listed about them, together, with the
-- same dismissals the class page's Dismiss makes. p_targets:
-- [{"kind": "watch", "assignment_id"}, {"kind": "missing", "assignment_id" |
-- "lab_assignment_id" | "assessment_assignment_id" | "hand_in_assignment_id"},
-- {"kind": "inactive", "class_id"}].
create function public.dismiss_student_from_home(p_group text, p_student_id uuid, p_item_key text, p_targets jsonb, p_shown jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_from  timestamptz := clock_timestamp();
  v_t     jsonb;
  v_id    uuid;
begin
  if p_group is null or p_group not in ('help', 'check') or p_targets is null or jsonb_typeof(p_targets) <> 'array'
     or jsonb_array_length(p_targets) not between 1 and 200 or coalesce(char_length(p_item_key), 0) not between 1 and 200 then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  for v_t in select * from jsonb_array_elements(p_targets) loop
    case v_t ->> 'kind'
      when 'watch' then
        perform public.dismiss_watch(p_student_id, (v_t ->> 'assignment_id')::uuid);
      when 'missing' then
        if v_t ? 'hand_in_assignment_id' then
          perform public.dismiss_hand_in_attention(p_student_id, (v_t ->> 'hand_in_assignment_id')::uuid);
        else
          perform public.dismiss_attention(p_student_id, 'missing', (v_t ->> 'assignment_id')::uuid, null,
                                           (v_t ->> 'lab_assignment_id')::uuid, (v_t ->> 'assessment_assignment_id')::uuid);
        end if;
      when 'inactive' then
        perform public.dismiss_attention(p_student_id, 'inactive', null, (v_t ->> 'class_id')::uuid);
      else
        raise exception 'mastery_lab: unknown item' using errcode = '22023';
    end case;
  end loop;
  insert into public.home_dismissals (user_id, kind, item_key, shown, started_at, dismissed_at)
  values (v_uid, p_group, p_item_key, coalesce(p_shown, '{}'::jsonb) || jsonb_build_object('student_id', p_student_id), v_from, clock_timestamp())
  on conflict on constraint home_dismissals_one do update
    set shown = excluded.shown, started_at = excluded.started_at, dismissed_at = excluded.dismissed_at
  returning id into v_id;
  return v_id;
end;
$$;

-- Everything else that can be dismissed: only this person's Home changes.
create function public.dismiss_from_home(p_kind text, p_item_key text, p_shown jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_id  uuid;
begin
  if p_kind is null or p_kind not in ('grading', 'score', 'practice') or coalesce(char_length(p_item_key), 0) not between 1 and 200 then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  perform private.require_role(case when p_kind = 'grading' then 'teacher' else 'student' end::public.app_role);
  insert into public.home_dismissals (user_id, kind, item_key, shown) values (v_uid, p_kind, p_item_key, coalesce(p_shown, '{}'::jsonb))
  on conflict on constraint home_dismissals_one do update
    set shown = excluded.shown, started_at = clock_timestamp(), dismissed_at = clock_timestamp()
  returning id into v_id;
  return v_id;
end;
$$;

-- Dismissals are never changed or removed, except: a Test student's, when
-- it's reset; and the ones "Put back" (or Undo) takes back, below.
create or replace function private.tg_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  if TG_OP = 'DELETE' and TG_TABLE_NAME in ('attention_dismissals', 'watch_dismissals')
     and current_setting('mastery_lab.put_back', true) = 'on' then
    return old;
  end if;
  raise exception 'mastery_lab: %.% is append-only (% rejected)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    using errcode = '55000';
end;
$$;

create function public.put_back_on_home(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_d   public.home_dismissals;
begin
  delete from public.home_dismissals d where d.id = p_id and d.user_id = v_uid returning * into v_d;
  if v_d.id is null then
    return;   -- put back already
  end if;
  if v_d.kind in ('help', 'check') then
    perform set_config('mastery_lab.put_back', 'on', true);
    delete from public.attention_dismissals x
     where x.teacher_id = v_uid and x.student_id = (v_d.shown ->> 'student_id')::uuid and x.dismissed_at between v_d.started_at and v_d.dismissed_at;
    delete from public.watch_dismissals x
     where x.teacher_id = v_uid and x.student_id = (v_d.shown ->> 'student_id')::uuid and x.dismissed_at between v_d.started_at and v_d.dismissed_at;
    perform set_config('mastery_lab.put_back', '', true);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Teacher Home: today's periods, and everything with a date
-- -----------------------------------------------------------------------------

-- Each of a teacher's periods this year and when it meets today: today in
-- its school calendar's time zone. has_times: its bell times are typed in.
create function public.teacher_day()
returns table (course_id uuid, course_name text, class_id uuid, period text, students int, has_times boolean, meets boolean,
               starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, co.name, c.id, coalesce(nullif(btrim(c.section), ''), c.name),
           (select count(*)::int from public.class_enrollments e where e.class_id = c.id and e.status = 'active' and not private.is_test_student(e.student_id)),
           t.has_times, m.starts_at is not null, m.starts_at, m.ends_at
      from public.classes c
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.school_year = private.current_school_year()
      left join public.school_periods sp on sp.id = c.school_period_id
      left join public.school_calendars sc on sc.id = sp.school_calendar_id
      cross join lateral (select sp.id is not null
                                 and exists (select 1 from public.day_type_times x where x.school_period_id = sp.id)
                                 and exists (select 1 from public.school_days d where d.school_calendar_id = sc.id) as has_times) t
      left join lateral (
        select dt.starts_at, dt.ends_at
          from (select (dt0.on_date + x.starts_at) at time zone sc.time_zone as starts_at, (dt0.on_date + x.ends_at) at time zone sc.time_zone as ends_at
                  from (select (now() at time zone sc.time_zone)::date as on_date) dt0
                  cross join lateral private.day_times(private.school_day_type(sc.id, dt0.on_date), dt0.on_date) x
                 where x.school_period_id = sp.id) dt
         where t.has_times
         limit 1) m on true
     where c.teacher_id = v_uid and c.archived_at is null
     order by m.starts_at nulls last, 4, co.name, c.id;
end;
$$;

-- A teacher's dated work, one row per item per period: due (or open) from
-- yesterday on, with how many are done. Excused students and the Test student
-- are left out. Assessments also say how many are working, and who left last.
create function public.teacher_dated_work()
returns table (kind text, activity_id uuid, item_id uuid, assignment_id uuid, course_id uuid, course_name text, class_id uuid, period text, title text, lab_id text,
               test_kind text, opens_at timestamptz, due_at timestamptz, questions int, total int, done int, working int, left_name text, left_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    with items as (
      select 'practice'::text as kind, act.id as activity_id, a.review_id as item_id, a.id as assignment_id, a.class_id, r.title, null::text as lab_id, null::text as test_kind,
             a.opens_at, a.due_at, null::int as questions
        from public.assignments a
        join public.reviews r on r.id = a.review_id
        join public.classes c on c.id = a.class_id
        join public.activities act on act.review_id = a.review_id and act.course_id = c.course_id
       where a.teacher_id = v_uid and a.archived_at is null and a.due_at > now() - interval '1 day'
      union all
      select 'lab', act.id, act.id, la.id, la.class_id, '', la.lab_id, null, la.opens_at, la.due_at, null
        from public.lab_assignments la
        join public.activities act on act.id = la.activity_id and act.archived_at is null
       where la.teacher_id = v_uid and la.archived_at is null and la.due_at > now() - interval '1 day'
      union all
      select 'video', act.id, v.id, va.id, va.class_id, v.title, null, null, va.opens_at, va.due_at, null
        from public.video_assignments va
        join public.videos v on v.id = va.video_id and v.archived_at is null
        join public.activities act on act.video_id = v.id
       where va.teacher_id = v_uid and va.archived_at is null and va.due_at > now() - interval '1 day'
      union all
      select 'handin', act.id, h.id, ha.id, ha.class_id, h.title, null, null, ha.opens_at, ha.due_at, null
        from public.hand_in_assignments ha
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.activities act on act.hand_in_id = h.id
       where ha.teacher_id = v_uid and ha.archived_at is null and ha.due_at > now() - interval '1 day'
      union all
      select 'test', act.id, t.id, aa.id, aa.class_id, t.title, null, t.kind::text, aa.opens_at, aa.closes_at,
             (select coalesce(sum(coalesce(i.draw_count, 1)), 0)::int from public.assessment_items i where i.assessment_id = t.id)
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
        join public.activities act on act.assessment_id = t.id
       where aa.teacher_id = v_uid and aa.archived_at is null
         and (aa.closes_at > now() - interval '1 day' or aa.closes_at is null)
    )
    select i.kind, i.activity_id, i.item_id, i.assignment_id, co.id, co.name, c.id, coalesce(nullif(btrim(c.section), ''), c.name), i.title, i.lab_id,
           i.test_kind, i.opens_at, i.due_at, i.questions, n.total, n.done, n.working,
           case when n.working > 0 then l.name end, case when n.working > 0 then l.at end
      from items i
      join public.classes c on c.id = i.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.school_year = private.current_school_year()
      cross join lateral (
        select count(*)::int as total,
               (count(*) filter (where case i.kind
                  when 'practice' then exists (select 1 from public.assignment_progress p where p.assignment_id = i.assignment_id and p.student_id = e.student_id and p.current_pct >= 100)
                  when 'lab' then exists (select 1 from public.lab_attempts x where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'handed_in')
                  when 'handin' then exists (select 1 from public.hand_in_versions v where v.assignment_id = i.assignment_id and v.student_id = e.student_id)
                  when 'video' then coalesce((select case when s.total > 0 then s.finished_at is not null else vp.completed_at is not null end
                                                from private.video_scores(i.assignment_id, e.student_id, null) s
                                                left join public.video_progress vp on vp.assignment_id = i.assignment_id and vp.student_id = e.student_id), false)
                  else exists (select 1 from public.assessment_attempts x
                                where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status <> 'in_progress' and not x.practice)
                       and not exists (select 1 from public.assessment_attempts x
                                        where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)
                end))::int as done,
               (count(*) filter (where i.kind = 'test' and exists (
                  select 1 from public.assessment_attempts x
                   where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)))::int as working
          from public.class_enrollments e
         where e.class_id = i.class_id and e.status = 'active' and not private.is_test_student(e.student_id)
           and not exists (select 1 from public.excused_work ew where ew.activity_id = i.activity_id and ew.student_id = e.student_id)
           and not (i.kind = 'video' and exists (select 1 from public.video_student_settings vs
                                                  where vs.assignment_id = i.assignment_id and vs.student_id = e.student_id and vs.excused))) n
      left join lateral (
        select pr.display_name as name, ev.occurred_at as at
          from public.assessment_events ev
          join public.assessment_attempts x on x.id = ev.attempt_id and x.status = 'in_progress' and not x.practice
          join public.profiles pr on pr.id = ev.student_id
         where i.kind = 'test' and ev.assignment_id = i.assignment_id and ev.kind = 'left' and ev.occurred_at > now() - interval '1 hour'
           and not private.is_test_student(ev.student_id)
           and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
         order by ev.id desc limit 1) l on true
     order by coalesce(i.due_at, i.opens_at), i.title, 8, i.assignment_id;
end;
$$;

-- What the teacher's News adds to Home's own lists, over the last 14 days:
-- students who left a quiz or test (one line per try), and finished imports.
create function public.teacher_news_events()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return jsonb_build_object(
    'left', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.at desc)
        from (
          select at.id as attempt_id, pr.display_name as student, t.id as test_id, t.title, t.kind, c.id as class_id, co.id as course_id, co.name as course,
                 coalesce(nullif(btrim(c.section), ''), c.name) as period, max(ev.occurred_at) as at, count(*)::int as times
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            join public.classes c on c.id = aa.class_id and c.archived_at is null
            join public.courses co on co.id = c.course_id
            join public.assessment_events ev on ev.assignment_id = aa.id and ev.kind = 'left' and ev.occurred_at > now() - interval '14 days'
            join public.assessment_attempts at on at.id = ev.attempt_id and not at.practice
            join public.profiles pr on pr.id = ev.student_id
           where aa.teacher_id = v_uid and not private.is_test_student(ev.student_id)
             and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
           group by at.id, pr.display_name, t.id, c.id, co.id
           order by 10 desc limit 50) x), '[]'::jsonb),
    'imports', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'course_id', i.course_id, 'course', co.name, 'status', i.status, 'at', i.finished_at) order by i.finished_at desc)
        from public.course_imports i join public.courses co on co.id = i.course_id
       where i.teacher_id = v_uid and i.status in ('done', 'failed') and i.finished_at > now() - interval '14 days'), '[]'::jsonb));
end;
$$;

-- "Needs grading": as before (20270520120000), plus when each one was handed in.
drop function public.work_to_grade();

create function public.work_to_grade()
returns table (
  course_id    uuid,
  class_id     uuid,
  period       text,
  course_name  text,
  hand_in_id   uuid,
  assessment_id uuid,
  activity_id  uuid,
  title        text,
  waiting      int,
  late         int,
  again        int,
  oldest_at    timestamptz,
  -- When each one waiting was handed in, newest first: News counts the new ones,
  -- and a dismissed row comes back when there's a newer one.
  handed_in_at timestamptz[]
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(*)::int,
           (count(*) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(*) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and g.total is not null
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(v.handed_in_at order by v.handed_in_at desc)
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
       -- The newest version, with no score yet.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and g.total is not null)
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
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
     order by 12, 2, 5, 6;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Student Home: scores and feedback that reached them
-- -----------------------------------------------------------------------------

-- In the last 14 days, newest first. Says a score is ready, never what it is.
create function public.my_scores()
returns table (kind text, assignment_id uuid, title text, test_kind text, course_id uuid, course_name text, teacher text, at timestamptz, has_note boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
       where ce.student_id = v_uid and ce.status = 'active' and private.results_released(cnt.id)
      union all
      select 'handin', ha.id, h.title, null, co.id, co.name, tp.display_name,
             greatest(g.graded_at, ha.results_released_at,
                      case when private.hand_in_release_of(ha.hand_in_id) = 'after_close' and ha.results_released_at is null
                           then coalesce(private.hand_in_close_at(ha.id, v_uid), private.hand_in_due_at(ha.id, v_uid)) end),
             btrim(coalesce(g.note, '')) <> '' or exists (select 1 from public.hand_in_marks m where m.version_id = v.id)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = v_uid
        join public.hand_in_grades g on g.version_id = v.id and g.total is not null
       where ce.student_id = v_uid and ce.status = 'active' and private.hand_in_released(v.id)
         and not exists (select 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_uid and n.version > v.version
                            and private.hand_in_released(n.id))
    ) x
   where x.at > now() - interval '14 days' and x.at <= now()
   order by x.at desc, x.id
   limit 50;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.tg_unit_moved_on(), private.can_read_post(uuid), private.post_showing(public.class_posts, timestamptz), private.student_posts(uuid)
  from public, anon, authenticated, service_role;

revoke all on function
  public.save_class_post(uuid, text, text, uuid[], text, timestamptz, text), public.stop_class_post(uuid, boolean), public.delete_class_post(uuid),
  public.teacher_class_posts(), public.class_post_unseen(uuid), public.my_class_news(), public.see_class_posts(uuid[]), public.unsee_class_post(uuid),
  public.family_class_news(), public.read_all_news(), public.open_news(text), public.save_news_choices(text[]), public.set_show_seen(boolean),
  public.dismiss_student_from_home(text, uuid, text, jsonb, jsonb), public.dismiss_from_home(text, text, jsonb), public.put_back_on_home(uuid),
  public.teacher_day(), public.teacher_dated_work(), public.teacher_news_events(), public.work_to_grade(), public.my_scores()
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_class_post(uuid, text, text, uuid[], text, timestamptz, text), public.stop_class_post(uuid, boolean), public.delete_class_post(uuid),
  public.teacher_class_posts(), public.class_post_unseen(uuid), public.my_class_news(), public.see_class_posts(uuid[]), public.unsee_class_post(uuid),
  public.family_class_news(), public.read_all_news(), public.open_news(text), public.save_news_choices(text[]), public.set_show_seen(boolean),
  public.dismiss_student_from_home(text, uuid, text, jsonb, jsonb), public.dismiss_from_home(text, text, jsonb), public.put_back_on_home(uuid),
  public.teacher_day(), public.teacher_dated_work(), public.teacher_news_events(), public.work_to_grade(), public.my_scores()
  to authenticated;
