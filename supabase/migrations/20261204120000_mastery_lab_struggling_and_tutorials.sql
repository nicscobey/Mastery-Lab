-- =============================================================================
-- Mastery Lab — 18: "struggling" watch flag and guided tutorials
--
-- Approved changes (2026-12-01):
--
--   * View student_struggling: a student is on watch for an assignment when
--     their last 20 answers there (counted since the teacher last pressed
--     Ignore for that student and assignment) are under 50% correct, i.e.
--     fewer than 10 right. Teachers only; same dismissal as the watch list.
--   * Table user_tutorials: which guided tours a user has finished ("Got it"
--     on the last popup). Readable only by its owner. RPCs complete_tutorial
--     and reset_tutorials ("Show tutorials again" in Profile).
--
-- Unchanged: mastery, replay, finalization, grading and the integrity
-- events. Tables 32 -> 33, views 10 -> 11, RPCs 52 -> 54.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Struggling (design §2.2 change 5)
-- -----------------------------------------------------------------------------

create view public.student_struggling
with (security_invoker = true) as
with recent as (
  select qr.assignment_id,
         qr.student_id,
         qr.is_correct,
         qr.answered_at,
         row_number() over (
           partition by qr.assignment_id, qr.student_id order by qr.response_seq desc
         ) as rn
  from public.question_responses qr
  join public.assignments a on a.id = qr.assignment_id
  where private.is_class_teacher(a.class_id)
    and qr.answered_at > coalesce((
          select max(d.dismissed_at) from public.watch_dismissals d
          where d.teacher_id = a.teacher_id and d.student_id = qr.student_id and d.assignment_id = a.id),
          '-infinity'::timestamptz)
)
select r.assignment_id,
       a.class_id,
       a.teacher_id,
       r.student_id,
       count(*)::int as recent_answers,
       count(*) filter (where r.is_correct)::int as recent_correct,
       max(r.answered_at) as latest_answer_at
from recent r
join public.assignments a on a.id = r.assignment_id
where r.rn <= 20
group by r.assignment_id, a.class_id, a.teacher_id, r.student_id
having count(*) = 20
   and count(*) filter (where r.is_correct) < 10;

-- -----------------------------------------------------------------------------
-- Tutorials (design §2.2 change 6)
-- -----------------------------------------------------------------------------

create table public.user_tutorials (
  user_id       uuid not null references public.profiles (id) on delete restrict,
  tutorial_key  text not null check (tutorial_key ~ '^[a-z][a-z_]{0,39}$'),
  completed_at  timestamptz not null default clock_timestamp(),
  primary key (user_id, tutorial_key)
);

alter table public.user_tutorials enable row level security;

create policy user_tutorials_select on public.user_tutorials
  for select to authenticated
  using (user_id = (select auth.uid()));

create function public.complete_tutorial(p_tutorial_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_tutorial_key is null or p_tutorial_key !~ '^[a-z][a-z_]{0,39}$' then
    raise exception 'mastery_lab: invalid tutorial key' using errcode = '22023';
  end if;
  insert into public.user_tutorials (user_id, tutorial_key)
  values (v_uid, p_tutorial_key)
  on conflict (user_id, tutorial_key) do nothing;
end;
$$;

create function public.reset_tutorials()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  delete from public.user_tutorials t where t.user_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges (design §8)
-- -----------------------------------------------------------------------------
revoke all on public.user_tutorials from anon, authenticated, service_role;
revoke all on public.student_struggling from anon, authenticated, service_role;
grant select on public.user_tutorials to authenticated;
grant select on public.student_struggling to authenticated;

revoke all on function
  public.complete_tutorial(text),
  public.reset_tutorials()
from public, anon, authenticated, service_role;
grant execute on function
  public.complete_tutorial(text),
  public.reset_tutorials()
to authenticated;
