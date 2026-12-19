-- Message students (docs/review/message-students.md): a teacher can read the
-- sign-in email of each student active in a period they teach, so STEMwise
-- can open an email to them (Gmail, or the computer's email app). Nic
-- approved showing teachers their students' emails on 2026-12-17.
--
-- Read only, additive: no table changes. Emails stay in auth.users; this is
-- the only way to read them, one teacher's own active students at a time.
-- Removed students, other teachers' students, students and anon get nothing.

create function public.student_emails(p_student_ids uuid[])
returns table (student_id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_student_ids is null or cardinality(p_student_ids) > 2000 then
    raise exception 'mastery_lab: ask for 2000 students or fewer at a time' using errcode = '22023';
  end if;
  return query
    select u.id, lower(u.email)::text
      from auth.users u
     where u.id = any (p_student_ids)
       and u.email is not null
       and exists (
         select 1 from public.class_enrollments e
           join public.classes c on c.id = e.class_id
          where e.student_id = u.id and e.status = 'active' and c.teacher_id = v_uid
       );
end;
$$;

revoke all on function public.student_emails(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.student_emails(uuid[]) to authenticated;
