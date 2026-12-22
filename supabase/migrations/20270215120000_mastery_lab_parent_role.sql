-- =============================================================================
-- STEMwise: the parent role (docs/roles-design.md §3–4), part 1 of 2.
--
-- New enum values go in their own migration: Postgres can't use a value
-- added in the same transaction. Nothing uses them yet; today's behavior is
-- unchanged.
-- =============================================================================

alter type public.app_role add value if not exists 'parent';
alter type public.code_attempt_kind add value if not exists 'parent_link';
