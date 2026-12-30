-- A teacher's own handout or answer key with slides made here
-- (docs/made-notes-design.md §5). The slides always stay STEMwise's; either
-- page can be the teacher's own file or link, and go back to the page made
-- from the slides. Needs 20271214230000 (notes made here).

create or replace function pg_temp.change(p_function regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_was text := pg_get_functiondef(p_function);
begin
  if (length(v_was) - length(replace(v_was, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'own pages: % isn''t as expected', p_function;
  end if;
  execute replace(v_was, p_old, p_new);
end;
$$;

select pg_temp.change('private.set_note_part(uuid, text, jsonb, uuid)',
  $o$  if private.made_here(p_note_id) or p_source ->> 'provider' = 'made' then$o$,
  $n$  if (case when private.made_here(p_note_id)
          then p_part = 'slides' or p_source is null or jsonb_typeof(p_source) = 'null'
          else p_source ->> 'provider' = 'made' end) then$n$);

-- Nobody reads a page the teacher put their own in place of.
select pg_temp.change('public.read_made_notes(uuid, text)',
  $o$       else false end) then$o$,
  $n$       else false end)
     or not exists (select 1 from public.note_parts p where p.note_id = p_note_id and p.part = p_part and p.provider = 'made') then$n$);

-- Pictures on the slides are read with the pages made from them, and only
-- those: a teacher's own page has its own file.
create function private.note_slide_files(p_note_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_kinds text[];
  v_had   uuid[];
begin
  select coalesce(array_agg('note_' || p.part), '{}') into v_kinds from public.note_parts p where p.note_id = p_note_id and p.provider = 'made';
  -- A file that came with a copied class stays, as for other things (private.tg_content_file_uses).
  select coalesce(array_agg(u.file_id), '{}') into v_had from public.content_file_uses u where u.item_id = p_note_id and u.item_kind = any (v_kinds);
  delete from public.content_file_uses u where u.item_id = p_note_id and u.item_kind = any (v_kinds);
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select distinct f.id, x.item_kind, p_note_id, s.teacher_id
    from public.note_slides s
    cross join lateral (
      select 'note_slides' as item_kind, private.content_file_ids(s.body_html || s.answer_html) as file_id
      union all
      select 'note_student', private.content_file_ids(s.blank_html) where s.on_handout
      union all
      select 'note_finished', private.content_file_ids(s.body_html || s.answer_html) where s.on_handout) x
    join public.content_files f on f.id = x.file_id
   where s.note_id = p_note_id and x.item_kind = any (v_kinds)
     and (private.works_with(s.teacher_id, f.teacher_id) or f.id = any (v_had)
          or exists (select 1 from public.content_file_uses u where u.file_id = f.id and u.teacher_id = s.teacher_id))
  on conflict do nothing;
end;
$$;
revoke all on function private.note_slide_files(uuid) from public, anon, authenticated, service_role;

select pg_temp.change('private.tg_note_slide_files()',
  $o$  -- A file that came with a copied class stays, as for other things (private.tg_content_file_uses).
  select coalesce(array_agg(u.file_id), '{}') into v_had from public.content_file_uses u
   where u.item_id = v_note and u.item_kind in ('note_slides', 'note_student', 'note_finished');
  delete from public.content_file_uses u where u.item_id = v_note and u.item_kind in ('note_slides', 'note_student', 'note_finished');
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select distinct f.id, x.item_kind, v_note, s.teacher_id
    from public.note_slides s
    cross join lateral (
      select 'note_slides' as item_kind, private.content_file_ids(s.body_html || s.answer_html) as file_id
      union all
      select 'note_student', private.content_file_ids(s.blank_html) where s.on_handout
      union all
      select 'note_finished', private.content_file_ids(s.body_html || s.answer_html) where s.on_handout) x
    join public.content_files f on f.id = x.file_id
   where s.note_id = v_note
     and (private.works_with(s.teacher_id, f.teacher_id) or f.id = any (v_had)
          or exists (select 1 from public.content_file_uses u where u.file_id = f.id and u.teacher_id = s.teacher_id))
  on conflict do nothing;
$o$,
  $n$  perform private.note_slide_files(v_note);
$n$);
select pg_temp.change('private.tg_note_slide_files()', $o$  v_had  uuid[];
$o$, '');

-- Back to the page made here: its pictures are read with it again.
select pg_temp.change('private.tg_note_part_file_use()',
  $o$  return coalesce(new, old);$o$,
  $n$  if TG_OP = 'UPDATE' and new.provider = 'made' then
    perform private.note_slide_files(new.note_id);
  end if;
  return coalesce(new, old);$n$);
