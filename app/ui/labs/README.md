# Lab components

React components for STEMwise's virtual labs, starting with the titration
lab: the 3D lab (`3d/`), Salty the lab assistant, and the lab's panels and
controls; and the Labs pages' parts (`labs-home.tsx`, `lab-catalog.tsx`,
`lab-start-panel.tsx`). The 2D SVG bench was retired on 2026-12-05. Must work at 1280×800 in Chrome, Safari and Edge, and be
keyboard-usable.

Lab logic stays in `lib/labs/` and routes in `app/(app)/labs/`. Decisions:
`docs/titration-lab.md`.
