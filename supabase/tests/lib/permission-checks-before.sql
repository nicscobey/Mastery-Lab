-- The four permission checks as they were before 20271213120000_mastery_lab_faster_permission_checks.sql, for faster-big-class.test.mjs. Also that migration's undo.
CREATE OR REPLACE FUNCTION private.given_away_class_ids()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(c.id), '{}')
    from public.classes_given_away g join public.classes c on c.course_id = g.course_id where g.owner_id = (select auth.uid());
$function$;
CREATE OR REPLACE FUNCTION private.given_away_course_ids()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(g.course_id), '{}') from public.classes_given_away g where g.owner_id = (select auth.uid());
$function$;
CREATE OR REPLACE FUNCTION private.is_class_teacher(p_class_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.classes c
    where c.id = p_class_id and (c.teacher_id = (select auth.uid()) and not coalesce(c.id = any ((select private.given_away_class_ids())::uuid[]), false) or c.id = any ((select private.shared_class_ids())::uuid[]))
  );
$function$;
CREATE OR REPLACE FUNCTION private.left_out_students()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
  select case
    when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-show-test-student', '') = '1' then '{}'::uuid[]
    else coalesce((select array_agg(ts.student_id) from public.test_students ts where (ts.teacher_id = (select auth.uid()) and not coalesce(ts.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or ts.class_id = any ((select private.shared_class_ids())::uuid[]))), '{}'::uuid[])
  end;
$function$;
