-- Game mode, step 2: the Quest look (docs/game-mode-design.md, GQ1).
--
-- Two settings and nothing else:
--   * courses.game_quest: the class's "Quest look and stars" switch (on).
--   * profiles.practice_plain_look: a student's own "Plain look" choice
--     (off), kept with the student, not the device.
-- Neither changes how attempts, answers, skill levels, scores or grades are
-- stored or read: they only choose how the practice page looks.
--
-- Dated after the video and Message N migrations (20270105 to 20270108), so
-- the order stays right whichever line goes live first.

alter table public.courses add column game_quest boolean not null default true;
alter table public.profiles add column practice_plain_look boolean not null default false;

-- The class's game settings. Only keys built so far are accepted; any other
-- key or a wrong type is refused rather than dropped, so the page can say so.
create function public.save_game_settings(p_course_id uuid, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_key text;
  v_val jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if v_key = 'quest' then
      if jsonb_typeof(v_val) <> 'boolean' then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      update public.courses c set game_quest = v_val::boolean where c.id = p_course_id;
    else
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  return (select jsonb_build_object('quest', c.game_quest) from public.courses c where c.id = p_course_id);
end;
$$;

-- A student's own Plain look switch (practice only).
create function public.set_practice_look(p_plain boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if p_plain is null then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  update public.profiles p set practice_plain_look = p_plain where p.id = v_uid;
  return p_plain;
end;
$$;

revoke all on function public.save_game_settings(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.set_practice_look(boolean) from public, anon, authenticated, service_role;
grant execute on function public.save_game_settings(uuid, jsonb) to authenticated;
grant execute on function public.set_practice_look(boolean) to authenticated;
