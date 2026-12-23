-- Students do only the labs their teacher assigns (Nic, Dec 22, 2026).
--
-- A new lab attempt must belong to a lab assignment. start_lab_attempt already
-- checks an assignment is open to the student and is done in guided mode, so
-- this ends free play and unassigned guided attempts, however they're asked for.
--
-- A trigger, not a change to start_lab_attempt, so it holds whatever that
-- function becomes. Attempts already made are untouched: they can still be
-- saved, handed in and read.

create function private.tg_lab_attempt_assigned()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.assignment_id is null then
    raise exception 'mastery_lab: a lab is done only when a teacher assigns it' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.tg_lab_attempt_assigned() from public, anon, authenticated, service_role;

create trigger lab_attempts_assigned before insert on public.lab_attempts
  for each row execute function private.tg_lab_attempt_assigned();
