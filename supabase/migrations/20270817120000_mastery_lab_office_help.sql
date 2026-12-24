-- =============================================================================
-- STEMwise: Help from the school office (docs/help-design.md, docs/observers-design.md).
--
-- Help and the school office were built apart. Without this, a message from
-- office staff who aren't teachers would reach the admins as "student".
-- Nothing else changes.
-- =============================================================================

alter table public.help_notes drop constraint help_notes_sender_role_check;
alter table public.help_notes add constraint help_notes_sender_role_check
  check (sender_role in ('student', 'teacher', 'observer', 'office', 'admin'));

do $$
declare
  v_old text := 'when private.user_has_role(v_sender, ''parent'')';
  v_def text := pg_get_functiondef('public.send_help(text, text, text, text, text, text, text)'::regprocedure);
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'send_help is not as expected';
  end if;
  execute replace(v_def, v_old, 'when private.is_office(v_sender) and not private.has_any_class(v_sender) then ''office''
    ' || v_old);
end;
$$;
