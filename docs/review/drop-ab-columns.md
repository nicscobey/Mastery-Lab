# Review: drop the two unused calendar columns

Branch `drop-ab-columns`, from `carry-progress`. You approved this on
2026-12-17 (`docs/roadmap.md`, 2026-12-10, item 4).

Nothing on screen changes.

## Migration

`20270103120000_mastery_lab_drop_ab_columns.sql` removes `day_types.base` and
`school_periods.meets`. They held the school calendar's first, A/B-only setup.
Nothing has used them since the weekday-times change went live on 2026-12-10.

**This can't be undone.** Whatever is in those two columns goes with them. On
the local database both were empty in every row (104 kinds of day, 56 school
periods), so nothing was lost there. The migration stops if a function still
names them or anything in the database depends on them.

Before deploying, this shows what the live columns still hold (it only reads):

```sql
select (select count(*) from public.day_types where base is not null) as kinds_of_day_with_a_b,
       (select count(*) from public.school_periods where meets is not null) as periods_with_a_b;
```

Numbers above 0 are expected if your calendar was set up before 2026-12-10.
They are the old A/B labels, which the current times replaced.

**Can the database go live before the code?** Yes. The live code doesn't use
the columns.

Spot-check after the database push (should return no rows):

```sql
select table_name, column_name from information_schema.columns
where table_schema = 'public'
  and (table_name, column_name) in (('day_types', 'base'), ('school_periods', 'meets'));
```

## Decisions

None.

## Checks

All run on this branch on 2026-12-17:

- Typecheck, lint and build: clean.
- Unit tests: 460 passed. Database tests: 356 passed.
- Browser tests: 318 passed, none failed, in Chromium and WebKit. 18 are
  skipped in WebKit on purpose: they need Chromium to slow the page down or
  measure jumps.

## Hand test

1. Open **School calendar**. Your kinds of day, their times and the month
   should look the same as before.
