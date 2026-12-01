# Titration Lab: decisions

Status: **milestone 1 (chemistry engine) done**; no screens yet. Branch: `titration-lab`.
Decided 2026-12-01.

## Goal

- An immersive, Labster-style virtual acid-base titration lab for honors
  chemistry students, built inside Mastery Lab.
- **Guided mode first, then free play.**
- **Salty**, a lab assistant character (the school's wolf mascot), guides
  students with **scripted dialogue**.

## Chemistry

| Item | Value |
|---|---|
| Analyte | Unknown HCl, **randomized per attempt, about 0.080 to 0.120 M** |
| Sample | **25.00 mL**, pipetted into the flask |
| Titrant | **0.100 M NaOH** |
| Burette | **50.00 mL**, read to **0.05 mL** |
| Indicators | **Phenolphthalein** (guided and free play). **Bromothymol blue** and **methyl orange** in free play only. |
| Level | Honors chemistry |

## Grading-ready attempt records

Every attempt produces **one attempt record** with:

- a **header** (who, which lab, mode, start time, the randomized unknown);
- a **timestamped event log** of what the student did;
- the **recorded data** (for example, burette readings);
- the student's **answers**;
- a **score**, computed by a **separate scoring module**.

**v1 does NOT save to the database.** Saving attempts to Supabase and Canvas
grade passback come after v1.

## Scope rules

| What | Where |
|---|---|
| Lab logic | `lib/labs/titration/` |
| Screens | `app/(app)/labs/titration/` (routes) and `app/ui/labs/` (components) |
| Images | `public/labs/titration/` |

**Don't change any other files, the database, or migrations without asking
first.**

## Tech

- **2D SVG graphics.** No 3D libraries.
- Must work at **1280×800** in **Chrome, Safari and Edge**.
- Must be **keyboard-usable**.

## Current state

- `/labs/titration` is a placeholder page ("Coming soon: Salty's titration
  lab.") inside the normal signed-in layout. It isn't in the navigation yet.
- **Milestone 1, the chemistry engine, is done** (`lib/labs/titration/`, no
  screens, no database): unknown generator, pH calculator, indicator colors,
  burette, attempt record. 32 tests with Node's built-in runner; the command
  is in `lib/labs/titration/README.md`.
- **Waiting on the user:** the scoring rubric (being finalized with the PM),
  the guided script and Salty's dialogue, and the mascot art. Scoring isn't
  built until the rubric arrives.
