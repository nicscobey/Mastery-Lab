-- One practice session's answers, found directly (docs/review/game-meter.md).
--
-- Starting practice, opening a session and ending one count that session's
-- answers (private.attempt_payload, private.last_activity). With no index on
-- attempt_id, each count read every answer in the database, several times a
-- call, so practice got slower with every answer any student gave.
--
-- Adds one index. Changes no data, no function and no permission.
-- Undo: drop index public.question_responses_attempt_idx;

create index question_responses_attempt_idx on public.question_responses (attempt_id);
