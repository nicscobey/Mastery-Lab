-- =============================================================================
-- Mastery Lab — 05: public RPC functions — profile, accounts, classes, enrollment
--
-- Every public RPC: SECURITY DEFINER, owned by postgres, search_path = '',
-- fully qualified names. Phases (design §1.2):
--   1. authorize BEFORE taking contentious locks (unlocked reads; generic deny)
--   2. lock in hierarchy order (design §6.1)
--   3. re-check ownership and state under the locks; read clock_timestamp()
--   4. write
-- RLS does not apply inside these functions; the explicit checks authorize.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Profile and accounts
-- -----------------------------------------------------------------------------

create function public.update_my_profile(p_display_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  update public.profiles p
     set display_name = btrim(p_display_name), updated_at = now()
   where p.id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- Admin only. Revokes any open invitation for the same email, stores only the
-- SHA-256 hash, and returns the one-time code exactly once.
create function public.create_teacher_invite(p_email text, p_expires_in interval default interval '14 days')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_email text := lower(btrim(p_email));
  v_code  text;
begin
  if v_email is null or v_email = '' then
    raise exception 'mastery_lab: email is required' using errcode = '22023';
  end if;
  if p_expires_in is null or p_expires_in <= interval '0' then
    raise exception 'mastery_lab: expires_in must be positive' using errcode = '22023';
  end if;

  -- L8: lock and revoke any open invitation for this email.
  perform 1 from public.teacher_invitations ti
   where ti.email = v_email and ti.accepted_at is null and ti.revoked_at is null
   order by ti.id
   for no key update;
  update public.teacher_invitations ti
     set revoked_at = now()
   where ti.email = v_email and ti.accepted_at is null and ti.revoked_at is null;

  v_code := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.teacher_invitations (email, code_hash, created_by, expires_at)
  values (v_email, private.hash_code(v_code), v_uid, now() + p_expires_in);
  return v_code;
end;
$$;

create function public.revoke_teacher_invite(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform 1 from public.teacher_invitations ti where ti.id = p_invitation_id for no key update;
  update public.teacher_invitations ti
     set revoked_at = now()
   where ti.id = p_invitation_id and ti.accepted_at is null and ti.revoked_at is null;
  if not found then
    raise exception 'mastery_lab: invitation not found or no longer open' using errcode = 'P0002';
  end if;
end;
$$;

-- Rate-limited (kind = teacher_invite). Failures are RETURNED (not raised) so
-- the attempt log row is kept: {"status": "redeemed" | "invalid" | "rate_limited"}.
create function public.redeem_teacher_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_user();
  v_inv   record;
  v_email text;
  v_confirmed timestamptz;
begin
  if private.user_has_role(v_uid, 'teacher') then
    raise exception 'mastery_lab: already a teacher' using errcode = '22023';
  end if;

  perform private.lock_user(v_uid);                                  -- L0
  if private.is_rate_limited(v_uid, 'teacher_invite') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select ti.* into v_inv
  from public.teacher_invitations ti
  where ti.code_hash = private.hash_code(btrim(coalesce(p_code, '')))
  for no key update;                                                 -- L8

  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed
  from auth.users u where u.id = v_uid;

  if v_inv.id is null
     or v_inv.accepted_at is not null
     or v_inv.revoked_at is not null
     or v_inv.expires_at <= now()
     or v_confirmed is null
     or v_email is distinct from v_inv.email then
    insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'teacher_invite', false);
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.teacher_invitations ti
     set accepted_at = now(), accepted_by = v_uid
   where ti.id = v_inv.id;
  insert into public.user_roles (user_id, role, granted_by, invitation_id)
  values (v_uid, 'teacher', v_inv.created_by, v_inv.id);
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'teacher_invite', true);
  return jsonb_build_object('status', 'redeemed');
end;
$$;

-- -----------------------------------------------------------------------------
-- Classes
-- -----------------------------------------------------------------------------

create function public.create_class(p_name text, p_section text, p_school_year text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
begin
  insert into public.classes (teacher_id, name, section, school_year)
  values (v_uid, btrim(p_name), nullif(btrim(p_section), ''), nullif(btrim(p_school_year), ''))
  returning id into v_id;
  insert into public.class_join_codes (class_id, code) values (v_id, private.generate_join_code());
  return v_id;
end;
$$;

create function public.update_class(p_class_id uuid, p_name text, p_section text, p_school_year text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  update public.classes c
     set name = btrim(p_name),
         section = nullif(btrim(p_section), ''),
         school_year = nullif(btrim(p_school_year), '')
   where c.id = p_class_id and c.teacher_id = v_uid;
end;
$$;

-- Archives a class: stops all practice in it (in-progress attempts are
-- abandoned with reason class_archived) and disables the join code.
create function public.archive_class(p_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_assignment uuid;
  r record;
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  perform 1 from public.class_join_codes j where j.class_id = p_class_id for no key update;
  if not exists (select 1 from public.classes c
                 where c.id = p_class_id and c.teacher_id = v_uid and c.archived_at is null) then
    raise exception 'mastery_lab: class is already archived' using errcode = '22023';
  end if;

  for v_assignment in                                                             -- L3 x, sorted
    select a.id from public.assignments a where a.class_id = p_class_id order by a.id
  loop
    perform 1 from public.assignments a where a.id = v_assignment for no key update;
  end loop;

  if exists (
    select 1 from public.assignments a
    where a.class_id = p_class_id and a.archived_at is null and a.mode = 'graded'
      and not private.graded_deadlines_passed(a.id)
  ) then
    raise exception 'mastery_lab: a live graded assignment in this class still has a deadline in the future'
      using errcode = '23514';
  end if;

  for r in                                                                        -- L5, sorted by key
    select pa.assignment_id, pa.student_id
    from public.practice_attempts pa
    join public.assignments a on a.id = pa.assignment_id
    where a.class_id = p_class_id and pa.status = 'in_progress'
    order by private.student_lock_key(pa.assignment_id, pa.student_id)
  loop
    perform private.lock_student(r.assignment_id, r.student_id);
    perform private.abandon_attempts(r.assignment_id, r.student_id, 'class_archived');
  end loop;

  update public.classes c set archived_at = clock_timestamp() where c.id = p_class_id;
  update public.class_join_codes j set enabled = false where j.class_id = p_class_id;
end;
$$;

-- All-or-nothing: every assignment that would become live must satisfy P.
create function public.unarchive_class(p_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_assignment uuid;
  v_failing uuid[];
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  if not exists (select 1 from public.classes c
                 where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: class is not archived' using errcode = '22023';
  end if;

  for v_assignment in                                                             -- L3 x, sorted
    select a.id from public.assignments a
    where a.class_id = p_class_id and a.archived_at is null order by a.id
  loop
    perform 1 from public.assignments a where a.id = v_assignment for no key update;
  end loop;

  perform 1 from public.learning_objectives lo                                    -- L4 sh, sorted
   where lo.id in (select ao.objective_id from public.assignment_objectives ao
                   join public.assignments a on a.id = ao.assignment_id
                   where a.class_id = p_class_id and a.archived_at is null)
   order by lo.id
   for share;

  select array_agg(a.id order by a.id) into v_failing
  from public.assignments a
  where a.class_id = p_class_id and a.archived_at is null
    and private.assignment_pool_failures(a.id) is not null;
  if v_failing is not null then
    raise exception 'mastery_lab: cannot unarchive class; assignment(s) % fail the question-pool requirement', v_failing
      using errcode = '23514',
            hint = 'Archive those assignments or fix their objectives first.';
  end if;

  update public.classes c set archived_at = null where c.id = p_class_id;
end;
$$;

create function public.rotate_join_code(p_class_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_code text;
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  perform 1 from public.class_join_codes j where j.class_id = p_class_id for update;
  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: class is archived' using errcode = '22023';
  end if;
  v_code := private.generate_join_code();
  update public.class_join_codes j set code = v_code, rotated_at = now() where j.class_id = p_class_id;
  return v_code;
end;
$$;

create function public.set_join_code_status(p_class_id uuid, p_enabled boolean, p_expires_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  perform 1 from public.class_join_codes j where j.class_id = p_class_id for no key update;
  if p_enabled and exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: cannot enable the join code of an archived class' using errcode = '22023';
  end if;
  update public.class_join_codes j
     set enabled = coalesce(p_enabled, false), expires_at = p_expires_at
   where j.class_id = p_class_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Enrollment
-- -----------------------------------------------------------------------------

-- Rate-limited (kind = class_join): more than 5 failures in 15 minutes or 20
-- in 24 hours. Failures are RETURNED (not raised) so the attempt log row is
-- kept. Errors are generic: {"status": "joined", "class_id": ...} |
-- {"status": "invalid"} | {"status": "rate_limited"}.
create function public.join_class(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('student');
  v_code   text := upper(btrim(coalesce(p_code, '')));
  v_class  uuid;
  v_status public.enrollment_status;
begin
  perform private.lock_user(v_uid);                                               -- L0
  if private.is_rate_limited(v_uid, 'class_join') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select j.class_id into v_class from public.class_join_codes j where j.code = v_code;
  if v_class is not null then
    perform 1 from public.classes c where c.id = v_class for share;               -- L1 sh
    -- Re-check under the lock.
    if not exists (
      select 1 from public.classes c
      join public.class_join_codes j on j.class_id = c.id
      where c.id = v_class and j.code = v_code and j.enabled
        and (j.expires_at is null or j.expires_at > clock_timestamp())
        and c.archived_at is null and c.teacher_id <> v_uid
    ) then
      v_class := null;
    end if;
  end if;

  if v_class is not null then
    select e.status into v_status
    from public.class_enrollments e
    where e.class_id = v_class and e.student_id = v_uid
    for no key update;                                                            -- L6
    if v_status = 'removed' then
      v_class := null;          -- removed students must be restored by the teacher
    end if;
  end if;

  if v_class is null then
    insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'class_join', false);
    return jsonb_build_object('status', 'invalid');
  end if;

  if v_status is null then
    insert into public.class_enrollments (class_id, student_id) values (v_class, v_uid);
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
    values (v_class, v_uid, 'joined', v_uid);
  end if;
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'class_join', true);
  return jsonb_build_object('status', 'joined', 'class_id', v_class);
end;
$$;

-- Exclusive class lock (L1 x) serializes removal against assignment creation
-- and all practice in the class (design §6.3).
create function public.remove_student(p_class_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_assignment uuid;
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid)
     or not exists (select 1 from public.class_enrollments e
                    where e.class_id = p_class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x

  for v_assignment in                                                             -- L5, sorted by key
    select a.id from public.assignments a
    where a.class_id = p_class_id
    order by private.student_lock_key(a.id, p_student_id)
  loop
    perform private.lock_student(v_assignment, p_student_id);
  end loop;

  perform 1 from public.class_enrollments e                                       -- L6 x
   where e.class_id = p_class_id and e.student_id = p_student_id
   for no key update;
  if not exists (select 1 from public.class_enrollments e
                 where e.class_id = p_class_id and e.student_id = p_student_id and e.status = 'active') then
    raise exception 'mastery_lab: student is not actively enrolled' using errcode = '22023';
  end if;

  update public.class_enrollments e
     set status = 'removed', removed_at = clock_timestamp()
   where e.class_id = p_class_id and e.student_id = p_student_id;
  insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
  values (p_class_id, p_student_id, 'removed', v_uid);

  for v_assignment in select a.id from public.assignments a where a.class_id = p_class_id loop
    perform private.abandon_attempts(v_assignment, p_student_id, 'student_removed');
  end loop;
end;
$$;

create function public.restore_student(p_class_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid)
     or not exists (select 1 from public.class_enrollments e
                    where e.class_id = p_class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = p_class_id for share;              -- L1 sh
  perform 1 from public.class_enrollments e                                       -- L6 x
   where e.class_id = p_class_id and e.student_id = p_student_id
   for no key update;

  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: class is archived' using errcode = '22023';
  end if;
  if not exists (select 1 from public.class_enrollments e
                 where e.class_id = p_class_id and e.student_id = p_student_id and e.status = 'removed') then
    raise exception 'mastery_lab: student is not removed' using errcode = '22023';
  end if;

  update public.class_enrollments e
     set status = 'active', removed_at = null
   where e.class_id = p_class_id and e.student_id = p_student_id;
  insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
  values (p_class_id, p_student_id, 'restored', v_uid);
end;
$$;
