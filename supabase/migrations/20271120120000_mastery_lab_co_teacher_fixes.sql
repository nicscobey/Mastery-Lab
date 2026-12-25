-- Co-teachers: three fixes (docs/co-teachers-design.md). Needs 20271018120000.
--
-- When a co-teacher calls a teacher function, its v_uid is the class's first
-- teacher (private.act_teacher). That's right for whose rows they are, and
-- wrong for a question about the person: are they an admin, what did they
-- turn on. Those ask auth.uid().
--
--   update_course        only an admin changes a class's school year: the one asking, not the class's teacher
--   class_post_unseen    the asker's own "who has seen it" switch, and only students of their periods
--   teacher_class_posts  its counts, for their periods too
--   other_teachers       an email, for teachers who share a name
--
-- The first three are changed where they stand, from the version in the
-- database, and it stops if one isn't as expected.
--
-- Undo: put the earlier versions of the four functions back.

create function pg_temp.change(p_function text, p_old text, p_new text, p_times integer default 1)
returns void
language plpgsql
as $$
declare
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_function;
  v_def := pg_get_functiondef(v_oid);
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then
    raise exception '% isn''t as expected: % should be there % time(s)', p_function, p_old, p_times;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.change('public.update_course', 'private.user_has_role(v_uid, ''admin'')', 'private.user_has_role((select auth.uid()), ''admin'')');
select pg_temp.change('public.class_post_unseen', 'n.user_id = v_uid', 'n.user_id = (select auth.uid())');
select pg_temp.change('public.class_post_unseen', 'where pp.post_id = p_id', 'where pp.post_id = p_id and private.may_see_class(pp.class_id)');
select pg_temp.change('public.teacher_class_posts', 'where v_seen and pp.post_id = p.id', 'where v_seen and pp.post_id = p.id and private.may_see_class(pp.class_id)');
drop function pg_temp.change(text, text, text, integer);

-- The other teachers, to choose from. When more than one teacher at the school has a name (the asker counts), each comes
-- with their email, to tell them apart.
drop function public.other_teachers();
create function public.other_teachers()
returns table (id uuid, name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select t.id, t.name, case when t.same > 1 then t.email end
      from (select p.id, p.display_name as name, lower(u.email)::text as email,
                   count(*) over (partition by lower(regexp_replace(btrim(p.display_name), '\s+', ' ', 'g'))) as same
              from public.profiles p
              join public.user_roles ur on ur.user_id = p.id and ur.role = 'teacher'
              join auth.users u on u.id = p.id) t
     where t.id <> v_uid
     order by lower(t.name), t.email;
end;
$$;
revoke all on function public.other_teachers() from public, anon, authenticated, service_role;
grant execute on function public.other_teachers() to authenticated;
