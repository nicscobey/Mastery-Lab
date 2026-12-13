# Graduated cylinder (100 mL)

- **Model:** `model.tsx`. Origin at the center of its hexagonal foot.
  1 mL markings, numbered every 10 mL; the inside is a true cylinder, so
  `cylinderLevelY(mL)` is exact. Read at the bottom of the meniscus, at
  eye level (the lab's "Cylinder, eye level" view).
- **Grips:** none yet (it tilts and pours out with a tool motion; held
  grips come when the density lab gets hands).
- **Ports:** `mouth`.
- **Verbs:** `read`, `pour` (into the sink), `slide-in-solid`.
- **Mistakes it can log:** reading from above (parallax), a misread, a
  dropped sample (splash).
