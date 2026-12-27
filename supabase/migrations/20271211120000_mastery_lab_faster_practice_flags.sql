-- Two "Needs attention" views that stay quick with many practice answers. Same
-- names, columns, rows and access as before: only how they're worked out changes.
--
--   student_speed_flags  each answer was compared with every other answer, so the
--                        time grew with the square of their number (over 8
--                        seconds, the limit, at about 14,000 answers). Now the
--                        times are sorted once and the classmates' median is
--                        found by its place.
--   student_struggling   read every answer to find the last 20 for each student
--                        and practice. Now it reads those 20.
--
-- Both run as the person asking (security_invoker), so row security decides
-- what they see, as before. Replacing a view keeps its grants.
--
-- Undo: put the earlier versions of the two views back.

create or replace view public.student_speed_flags with (security_invoker = true) as
with timed as (
  select qr.id, qr.assignment_id, qr.student_id, qr.question_id, qr.response_ms, qr.answered_at
  from public.question_responses qr
  where qr.is_correct and qr.response_ms is not null
), ranked as (
  -- Each time's place among all the times for its question.
  select t.question_id, t.student_id, t.response_ms, t.id,
         row_number() over (partition by t.question_id order by t.response_ms, t.id) as place,
         count(*) over (partition by t.question_id) as all_times
  from timed t
), own as (
  -- The same, counted among the student's own times.
  select r.question_id, r.student_id, r.place, r.all_times,
         row_number() over w as nth, count(*) over (partition by r.question_id, r.student_id) as mine
  from ranked r window w as (partition by r.question_id, r.student_id order by r.response_ms, r.id)
), others as (
  -- Where the middle of everyone else's times is: its place among theirs, plus
  -- the student's own times that come before it.
  select o.question_id, o.student_id,
         count(*) over (partition by o.question_id) - 1 as others,
         o.low + o.before_low as low_place, o.high + o.before_high as high_place
  from (
    select x.question_id, x.student_id, x.low, x.high,
           count(*) filter (where x.place - x.nth < x.low) as before_low,
           count(*) filter (where x.place - x.nth < x.high) as before_high
    from (select w.*, (w.all_times - w.mine - 1) / 2 + 1 as low, (w.all_times - w.mine) / 2 + 1 as high from own w) x
    group by x.question_id, x.student_id, x.low, x.high
  ) o
), medians as (
  select o.question_id, o.student_id, (l.response_ms::double precision + h.response_ms) / 2 as median_ms
  from others o
  join ranked l on l.question_id = o.question_id and l.place = o.low_place
  join ranked h on h.question_id = o.question_id and h.place = o.high_place
  where o.others >= 5
), rated as (
  select t.student_id, t.assignment_id, t.answered_at,
         t.response_ms::double precision / nullif(m.median_ms, 0) as ratio
  from timed t join medians m on m.question_id = t.question_id and m.student_id = t.student_id
)
select r.student_id, count(*)::integer as answers, count(distinct r.assignment_id)::integer as assignments,
  round((percentile_cont(0.5) within group (order by r.ratio))::numeric, 3) as median_ratio
from rated r
where r.ratio is not null
  and (select private.is_teacher())
  and r.answered_at > coalesce((
        select max(d.dismissed_at) from public.watch_dismissals d
        where (d.teacher_id = (select auth.uid()) or d.teacher_id = any ((select private.shared_teacher_ids())::uuid[]))
          and d.student_id = r.student_id and d.assignment_id is null), '-infinity')
group by r.student_id
having count(*) >= 20 and count(distinct r.assignment_id) >= 2 and percentile_cont(0.5) within group (order by r.ratio) <= 0.33;

create or replace view public.student_struggling with (security_invoker = true) as
select a.id as assignment_id, a.class_id, a.teacher_id, p.student_id,
  r.answers as recent_answers, r.correct as recent_correct, r.latest as latest_answer_at
from public.assignments a
join public.assignment_progress p on p.assignment_id = a.id
cross join lateral (
  select count(*)::integer as answers, count(*) filter (where x.is_correct)::integer as correct, max(x.answered_at) as latest
  from (
    select qr.is_correct, qr.answered_at from public.question_responses qr
    where qr.assignment_id = a.id and qr.student_id = p.student_id
      and qr.answered_at > coalesce((
            select max(d.dismissed_at) from public.watch_dismissals d
            where d.teacher_id = a.teacher_id and d.student_id = p.student_id and d.assignment_id = a.id), '-infinity')
    order by qr.response_seq desc limit 20
  ) x
) r
where private.is_class_teacher(a.class_id) and r.answers = 20 and r.correct < 10 and private.is_given(a.id, p.student_id);
