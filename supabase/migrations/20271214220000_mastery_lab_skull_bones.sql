-- =============================================================================
-- The bones of the skull, on the dissection table
--   (docs/labs/dissection-lab.md)
-- =============================================================================
--   One more lab can be added and started. It has no hidden value to draw:
--   start_lab_attempt already leaves out every 'dissection-' lab (20271214180000).
--
-- No table changes, and nothing about other labs' attempts or scores.
-- Deploy order: after 20271214210000, and before the app.
-- =============================================================================

create or replace function private.lab_is_available(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in (
    'titration', 'unlabeled-jar', 'lesson-mole-ratios', 'lesson-balancing-equations',
    'dissection-abs', 'dissection-arm', 'dissection-forearm', 'dissection-thigh', 'dissection-leg',
    'dissection-arm-bones', 'dissection-leg-bones', 'dissection-trunk-bones', 'dissection-skull-bones'
  );
$$;
