-- STEMwise: hand-in from a computer, phone handoff (docs/hand-in-grader-calendar-design.md,
-- Part 1 "Ways to add pages"; queue H2; docs/review/hand-in-camera.md).
--
-- On a computer, a student can show a QR code (or a short code like
-- "KX4 29P") and take the photos with their phone. The phone needs no
-- sign-in: the code alone lets it add pages to that one student's draft of
-- that one hand-in, for 15 minutes, and stops once they hand in. The phone
-- sends each photo (already shrunk and checked on the phone) to the
-- database; the student's computer, polling, picks it up, uploads it to the
-- private bucket as the student, and adds it to the draft. So no new storage
-- rule and no privileged key are needed.
--
-- Codes are stored only as hashes. The QR link carries a long random token
-- (32 bytes); the short code is 6 letters and digits, and wrong guesses are
-- limited for everyone together (at most 100 in 10 minutes), so guessing a
-- live code is hopeless. The phone sees only the student's first name and
-- the hand-in's title.

-- -----------------------------------------------------------------------------
-- 1. Codes, phone pages waiting for the computer, and wrong guesses
-- -----------------------------------------------------------------------------

create table public.hand_in_phone_codes (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null,
  class_id       uuid not null,
  student_id     uuid not null,
  token_hash     bytea not null unique,
  code_hash      bytea not null,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  stopped_at     timestamptz,
  constraint hand_in_phone_codes_assignment_fkey foreign key (assignment_id, class_id)
    references public.hand_in_assignments (id, class_id) on delete restrict,
  constraint hand_in_phone_codes_enrollment_fkey foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index hand_in_phone_codes_code_idx on public.hand_in_phone_codes (code_hash);
create index hand_in_phone_codes_student_idx on public.hand_in_phone_codes (student_id, assignment_id);

create table public.hand_in_phone_pages (
  id             uuid primary key default gen_random_uuid(),
  code_id        uuid not null references public.hand_in_phone_codes (id) on delete restrict,
  assignment_id  uuid not null,
  student_id     uuid not null,
  photo          bytea not null check (octet_length(photo) between 100 and 4194304),
  thumb          bytea not null check (octet_length(thumb) between 100 and 524288),
  width          integer check (width is null or width between 1 and 20000),
  height         integer check (height is null or height between 1 and 20000),
  sharpness      real,
  brightness     real check (brightness is null or brightness between 0 and 255),
  created_at     timestamptz not null default now(),
  claimed_at     timestamptz
);
create index hand_in_phone_pages_student_idx on public.hand_in_phone_pages (student_id, assignment_id, created_at);

create table public.hand_in_code_guesses (
  at timestamptz not null default now()
);
create index hand_in_code_guesses_at_idx on public.hand_in_code_guesses (at);

-- Nobody reads these directly (no table privileges): only through the
-- functions below. The policies say whose rows they'd be.
alter table public.hand_in_phone_codes enable row level security;
alter table public.hand_in_phone_pages enable row level security;
alter table public.hand_in_code_guesses enable row level security;
create policy hand_in_phone_codes_select on public.hand_in_phone_codes
  for select to authenticated using (student_id = (select auth.uid()));
create policy hand_in_phone_pages_select on public.hand_in_phone_pages
  for select to authenticated using (student_id = (select auth.uid()));

create function private.hand_in_code_hash(p_text text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(p_text, 'UTF8'), 'sha256');
$$;

-- "kx4-29p", "KX4 29P" → "KX429P". Letters and digits that can't be mixed
-- up (no 0, O, 1, I or L).
create function private.normal_hand_in_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- A live code by its token: not stopped, not expired, nothing handed in
-- since it was made, and the hand-in still open to the student.
create function private.live_hand_in_phone_code(p_token text)
returns public.hand_in_phone_codes
language plpgsql
stable
set search_path = ''
as $$
declare
  v public.hand_in_phone_codes;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v from public.hand_in_phone_codes c
   where c.token_hash = private.hand_in_code_hash(p_token)
     and c.stopped_at is null and c.expires_at > now();
  if v.id is null then
    return null;
  end if;
  if exists (select 1 from public.hand_in_versions x
              where x.assignment_id = v.assignment_id and x.student_id = v.student_id and x.handed_in_at >= v.created_at) then
    return null;
  end if;
  if not exists (
    select 1 from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ha.id = v.assignment_id and ha.archived_at is null and ha.opens_at <= now()
       and (private.hand_in_close_at(ha.id, v.student_id) is null or private.hand_in_close_at(ha.id, v.student_id) > now())) then
    return null;
  end if;
  return v;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. The student's computer
-- -----------------------------------------------------------------------------

-- "Use your phone": a new code for 15 minutes (earlier ones stop). Returns
-- {"token", "code", "expires_at"}; only the hashes are kept.
create function public.start_hand_in_phone(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('student');
  v_ha       public.hand_in_assignments;
  v_token    text;
  v_code     text;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes    bytea;
  v_expires  timestamptz := now() + interval '15 minutes';
  v_try      integer := 0;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  update public.hand_in_phone_codes c set stopped_at = now()
   where c.student_id = v_uid and c.assignment_id = v_ha.id and c.stopped_at is null;
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  loop
    v_try := v_try + 1;
    v_bytes := extensions.gen_random_bytes(6);
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.hand_in_phone_codes c
                           where c.code_hash = private.hand_in_code_hash(v_code)
                             and c.stopped_at is null and c.expires_at > now())
           or v_try > 20;
  end loop;
  insert into public.hand_in_phone_codes (assignment_id, class_id, student_id, token_hash, code_hash, expires_at)
  values (v_ha.id, v_ha.class_id, v_uid, private.hand_in_code_hash(v_token), private.hand_in_code_hash(v_code), v_expires);
  return jsonb_build_object('token', v_token, 'code', substr(v_code, 1, 3) || ' ' || substr(v_code, 4, 3), 'expires_at', v_expires);
end;
$$;

-- "Stop using the phone".
create function public.stop_hand_in_phone(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  update public.hand_in_phone_codes c set stopped_at = now()
   where c.student_id = v_uid and c.assignment_id = p_assignment_id and c.stopped_at is null;
end;
$$;

-- Pages the phone sent, for the computer to upload: up to 4 at a time,
-- oldest first. A page taken more than 2 minutes ago and not finished (the
-- computer was closed mid-upload) can be taken again.
create function public.claim_hand_in_phone_pages(p_assignment_id uuid)
returns table (id uuid, photo bytea, thumb bytea, width integer, height integer, sharpness real, brightness real)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  update public.hand_in_phone_pages p set claimed_at = now()
   where p.id in (select q.id from public.hand_in_phone_pages q
                   where q.student_id = v_uid and q.assignment_id = p_assignment_id
                     and (q.claimed_at is null or q.claimed_at < now() - interval '2 minutes')
                   order by q.created_at
                   limit 4
                   for update skip locked)
  returning p.id, p.photo, p.thumb, p.width, p.height, p.sharpness, p.brightness;
end;
$$;

-- A phone page is in the draft now (or couldn't be): it goes.
create function public.drop_hand_in_phone_page(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  delete from public.hand_in_phone_pages p where p.id = p_id and p.student_id = v_uid;
end;
$$;

-- Whether the student's phone code is still live, and how many phone pages
-- are waiting (the computer's "Waiting for your phone…").
create function public.hand_in_phone_state(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_code public.hand_in_phone_codes;
begin
  select * into v_code from public.hand_in_phone_codes c
   where c.student_id = v_uid and c.assignment_id = p_assignment_id and c.stopped_at is null and c.expires_at > now()
     and not exists (select 1 from public.hand_in_versions x
                      where x.assignment_id = c.assignment_id and x.student_id = c.student_id and x.handed_in_at >= c.created_at)
   order by c.created_at desc limit 1;
  return jsonb_build_object(
    'live', v_code.id is not null,
    'expires_at', v_code.expires_at,
    'waiting', (select count(*) from public.hand_in_phone_pages p where p.student_id = v_uid and p.assignment_id = p_assignment_id));
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. The phone (no sign-in)
-- -----------------------------------------------------------------------------

-- The short code typed on the phone, for its token. Wrong codes count toward
-- a limit for everyone (100 in 10 minutes); past it, every try is refused
-- until it's under again ("scan the QR code instead").
create function public.redeem_hand_in_phone_code(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code  text := private.normal_hand_in_code(p_code);
  v_row   public.hand_in_phone_codes;
  v_token text;
begin
  delete from public.hand_in_code_guesses g where g.at < now() - interval '1 hour';
  if (select count(*) from public.hand_in_code_guesses g where g.at > now() - interval '10 minutes') >= 100 then
    raise exception 'mastery_lab: too many tries; wait a few minutes or scan the QR code instead' using errcode = '55000';
  end if;
  if v_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$' then
    select * into v_row from public.hand_in_phone_codes c
     where c.code_hash = private.hand_in_code_hash(v_code) and c.stopped_at is null and c.expires_at > now()
     order by c.created_at desc limit 1;
  end if;
  if v_row.id is null then
    insert into public.hand_in_code_guesses default values;
    return null;
  end if;
  -- A new token for this code (the QR's own still works): the short code
  -- is only a way to the same place.
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.hand_in_phone_codes (assignment_id, class_id, student_id, token_hash, code_hash, created_at, expires_at)
  values (v_row.assignment_id, v_row.class_id, v_row.student_id, private.hand_in_code_hash(v_token),
          v_row.code_hash, v_row.created_at, v_row.expires_at);
  return v_token;
end;
$$;

-- What the phone shows: the student's first name, the hand-in's title, the
-- photo check, how many pages there are and room for, and when the code
-- stops. Null when the code isn't live.
create function public.hand_in_phone_info(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.hand_in_phone_codes := private.live_hand_in_phone_code(p_token);
  v_name  text;
  v_title text;
  v_check text;
  v_pages integer;
begin
  if v.id is null then
    return null;
  end if;
  select nullif(split_part(btrim(coalesce(p.display_name, '')), ' ', 1), '') into v_name
    from public.profiles p where p.id = v.student_id;
  select h.title, coalesce(h.photo_sharpness, co.photo_sharpness) into v_title, v_check
    from public.hand_in_assignments ha
    join public.hand_ins h on h.id = ha.hand_in_id
    join public.classes c on c.id = ha.class_id
    join public.courses co on co.id = c.course_id
   where ha.id = v.assignment_id;
  v_pages := (select count(*) from public.hand_in_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id and p.version_id is null)
           + (select count(*) from public.hand_in_phone_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id);
  return jsonb_build_object('first_name', coalesce(v_name, 'you'), 'title', v_title, 'photo_check', v_check,
                            'pages', v_pages, 'max_pages', 20, 'expires_at', v.expires_at);
end;
$$;

-- A photo from the phone, for the computer to add to the draft. p_page:
-- {"width", "height", "sharpness", "brightness"}; both files must be JPEGs.
-- Returns how many pages there are now.
create function public.add_hand_in_phone_page(p_token text, p_page jsonb, p_photo bytea, p_thumb bytea)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.hand_in_phone_codes := private.live_hand_in_phone_code(p_token);
  v_pages integer;
begin
  if v.id is null then
    raise exception 'mastery_lab: this code has stopped working; make a new one on your computer' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hand_in:' || v.assignment_id::text || ':' || v.student_id::text, 0));
  if p_photo is null or p_thumb is null or substr(p_photo, 1, 3) <> '\xffd8ff'::bytea or substr(p_thumb, 1, 3) <> '\xffd8ff'::bytea then
    raise exception 'mastery_lab: that photo didn''t send properly; take it again' using errcode = '22023';
  end if;
  if octet_length(p_photo) > 4194304 then
    raise exception 'mastery_lab: that photo is too big; take it again' using errcode = '22023';
  end if;
  v_pages := (select count(*) from public.hand_in_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id and p.version_id is null)
           + (select count(*) from public.hand_in_phone_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id);
  if v_pages >= 20 then
    raise exception 'mastery_lab: a hand-in can have at most 20 pages' using errcode = '22023';
  end if;
  insert into public.hand_in_phone_pages (code_id, assignment_id, student_id, photo, thumb, width, height, sharpness, brightness)
  values (v.id, v.assignment_id, v.student_id, p_photo, p_thumb,
          (p_page ->> 'width')::int, (p_page ->> 'height')::int,
          (p_page ->> 'sharpness')::real, (p_page ->> 'brightness')::real);
  return v_pages + 1;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.hand_in_phone_codes, public.hand_in_phone_pages, public.hand_in_code_guesses
  from anon, authenticated, service_role;

revoke all on function
  private.hand_in_code_hash(text),
  private.normal_hand_in_code(text),
  private.live_hand_in_phone_code(text),
  public.start_hand_in_phone(uuid),
  public.stop_hand_in_phone(uuid),
  public.claim_hand_in_phone_pages(uuid),
  public.drop_hand_in_phone_page(uuid),
  public.hand_in_phone_state(uuid),
  public.redeem_hand_in_phone_code(text),
  public.hand_in_phone_info(text),
  public.add_hand_in_phone_page(text, jsonb, bytea, bytea)
from public, anon, authenticated, service_role;

grant execute on function
  public.start_hand_in_phone(uuid),
  public.stop_hand_in_phone(uuid),
  public.claim_hand_in_phone_pages(uuid),
  public.drop_hand_in_phone_page(uuid),
  public.hand_in_phone_state(uuid),
  public.redeem_hand_in_phone_code(text),
  public.hand_in_phone_info(text),
  public.add_hand_in_phone_page(text, jsonb, bytea, bytea)
to authenticated;

-- The phone has no session.
grant execute on function
  public.redeem_hand_in_phone_code(text),
  public.hand_in_phone_info(text),
  public.add_hand_in_phone_page(text, jsonb, bytea, bytea)
to anon;
