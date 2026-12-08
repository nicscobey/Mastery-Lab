-- Navigation redesign, phase 3: drop the old class-less signatures.
--
-- Migration 2 (20261208120000_mastery_lab_units.sql) kept
-- create_objective(text, text, text) and create_review(text, text) as
-- wrappers so the live app kept working until the phase 2 app deploy. Since
-- phase 3 every caller passes a class and a unit (create_objective(uuid,
-- uuid, text, text, text), create_review(uuid, uuid, text, text)), so the
-- wrappers and the helper only they use go.
--
-- Push this only AFTER the phase 3 app is live (docs/redesign-phase-3-plan.md,
-- decision 7): the old app would fail on "New skill" and "New practice".

drop function public.create_objective(text, text, text);
drop function public.create_review(text, text);

-- Only the two wrappers above called it.
drop function private.default_course(uuid);
