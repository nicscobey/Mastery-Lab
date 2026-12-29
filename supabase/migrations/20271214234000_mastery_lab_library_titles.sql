-- The mole ratios lesson and its notes are now called "Introduction to
-- Stoichiometry". Its practice, check and test say so too. What a teacher adds
-- takes its title from here, so the library's page alone couldn't be changed.
--
-- Only these three titles. No question, answer, score, or copy already in a
-- class changes. Each is left alone when it isn't there, or isn't the title
-- expected. Safe to run again.
--
-- Undo: the same three, with the titles the other way round.

update private.library_practice set content = jsonb_set(content, '{title}', '"Practice: Introduction to Stoichiometry"')
 where id = 'practice-mole-ratios' and content ->> 'title' = 'Practice: Mole ratios';

update private.library_checks set content = jsonb_set(content, '{title}', '"Check: Introduction to Stoichiometry"')
 where id = 'check-mole-ratios' and content ->> 'title' = 'Check: Mole ratios';

update private.library_tests set content = jsonb_set(content, '{title}', '"Introduction to Stoichiometry test"')
 where id = 'test-mole-ratios' and content ->> 'title' = 'Mole ratios test';
