-- Four permission checks that nearly every row rule uses, quicker. Same rules,
-- same answers, same people: only the language they're written in changes.
--
-- One list of quiz scores for a big class asks them tens of thousands of times,
-- because the row rules run again inside each function the list calls. Written in
-- sql, the database works out how to run them again every time. Written in
-- plpgsql, it works that out once for each connection. It never keeps an
-- answer: each call reads who is asking, and the tables, again.
--
-- `create or replace` keeps each function's owner and grants.
--
-- Undo (this file alone): the same four with `language sql` and without
-- begin, return and end, as in supabase/tests/lib/permission-checks-before.sql.

create or replace function private.given_away_class_ids()
returns uuid[]
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
begin
  return (select coalesce(array_agg(c.id), '{}')
    from public.classes_given_away g join public.classes c on c.course_id = g.course_id where g.owner_id = (select auth.uid()));
end;
$$;

create or replace function private.given_away_course_ids()
returns uuid[]
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
begin
  return (select coalesce(array_agg(g.course_id), '{}') from public.classes_given_away g where g.owner_id = (select auth.uid()));
end;
$$;

create or replace function private.is_class_teacher(p_class_id uuid)
returns boolean
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
begin
  return exists (
    select 1 from public.classes c
    where c.id = p_class_id and (c.teacher_id = (select auth.uid()) and not coalesce(c.id = any ((select private.given_away_class_ids())::uuid[]), false) or c.id = any ((select private.shared_class_ids())::uuid[]))
  );
end;
$$;

create or replace function private.left_out_students()
returns uuid[]
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
begin
  return case
    when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-show-test-student', '') = '1' then '{}'::uuid[]
    else coalesce((select array_agg(ts.student_id) from public.test_students ts where (ts.teacher_id = (select auth.uid()) and not coalesce(ts.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or ts.class_id = any ((select private.shared_class_ids())::uuid[]))), '{}'::uuid[])
  end;
end;
$$;
