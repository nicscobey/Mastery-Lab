# Redox: following the electrons, the lab

A lab for Unit 8's two days of redox notes, in one run. **A first version, for a teacher's Preview only:** it's Coming soon in the lab
list, has no database part, and students can't open it (`docs/review/new-labs.md`). It follows `unified-lab-ux.md`, on the activity
series lab's bench (`activity-series-lab.md`) and the shared guided page.

## What it's for

By the end students can:

1. Say what's oxidized and what's reduced, from which way electrons go (LEO, GER).
2. Find an oxidation state from the rules, and solve for one that has no rule.
3. Compare oxidation states before and after, to say what's oxidized and reduced.
4. Name the oxidizing and reducing agents, and tell redox from not redox.
5. Write half-reactions, with electrons on the right side and charge balanced.
6. Balance an ionic equation by making electrons lost equal electrons gained.

**Not here:** balancing in acid or base with H₂O, batteries and cell voltage.
**Needs first:** single replacement and the activity series (Unit 6).

## The guided run (seven parts)

| Part | The student | Salty teaches |
| --- | --- | --- |
| Trading electrons | Zn in CuSO₄, Zn in HCl | Oxidation, reduction, LEO says GER |
| Oxidation states | Uses the rules; finds S in SO₄²⁻ | The seven rules; solving for x, with N in NO₃⁻ |
| Before and after | Ni in AgNO₃ | Set aside what's the same, write states, compare |
| Agents | Cl₂ in KBr; sorts two reactions | Reducing and oxidizing agents; when it isn't redox |
| Half-reactions | Mg + Sn²⁺; H⁺ to H₂ | Which side electrons go on; checking charge |
| Balancing electrons | Al + Ni²⁺, after Mg + Ag⁺ | Multiply, cancel, add, check atoms and charge |
| Mystery questions | Seven questions, 11 boxes, one check each | Explains each answer after the check |

The words, the rules, their order and the balancing steps are the notes' own.
Teaching, help and practice work as in the ionic equations lab: an example on
the card first, a wrong answer is told what went wrong and how to get it right,
and one more like it only for a student who missed.

The displays under the window say what's oxidized and what's reduced. They're
off while that's the question.

## The code

- `lib/labs/redox/`: half-reactions, oxidation states, steps, tests.
- `app/ui/labs/redox/`: card pictures and notebook.
- The bench, the magnified window and the buttons are `metals/`'s. The window
  is its own piece (`app/ui/labs/metals/window.tsx`), so another way of showing
  atoms and electrons can replace it in both labs at once.
