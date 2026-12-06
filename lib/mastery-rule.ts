// Mastery method v1 (design §4.2). The database is the source of truth: these
// values are fixed by checks on public.assignments and only used here to
// explain progress to students. Safe to import from client components.
export const MASTERY_RULE = {
  distinct: 10,
  window: 10,
  windowRequired: 9,
  recent: 5,
  recentRequired: 4,
  sentence:
    "To be proficient in an objective, answer at least 10 different questions, getting 9 of your last 10 and 4 of your last 5 right.",
} as const;
