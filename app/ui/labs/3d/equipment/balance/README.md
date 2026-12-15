# Electronic balance (400 g, 0.01 g)

- **Model:** `model.tsx`. Origin at the center of its feet. The display
  shows what the density model says it shows (`balanceShows`): it settles
  over about a second after anything on the pan changes.
- **Grips:** none (it's pressed and loaded, not held).
- **Ports:** `pan`, where the weigh boat or a sample sits.
- **Verbs:** `tare`, `wait-until-steady`, `read`.
- **Mistakes it can log:** not tared, a wet sample, reading before it
  settles (the lab model logs them).
