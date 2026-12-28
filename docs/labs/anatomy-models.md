# Anatomy lab: where the 3D models come from

Our own record. The lab itself shows only the credit line in its Menu.
Review only: the lab is a demo (`demo/anatomy`), not in the app.

## What the lab may and may not say

- The credit line names each source and its license, and says "Changed for
  this lab". CC BY 4.0 asks for those three things (license, section 3a).
- Nic, 2026-12-28: the lab does not say that parts of the female body are
  adapted from the male model. It must not claim the opposite either (for
  example "a scan of a real woman").

## Sources

| Source | License | Used for |
| --- | --- | --- |
| BodyParts3D, © The Database Center for Life Science | CC BY 4.0 | Male body: skin, bones, organs, vessels, the external oblique, and every arm and forearm muscle |
| Human Reference Atlas 3D Reference Object Library, HuBMAP | CC BY 4.0 | Heart and lungs. Downloaded for the female body: skin v1.3, pelvis v1.3 |
| Visible Human Female, University of Denver (Andreassen et al., doi 10.56902/COB.vh.2022.1) | CC BY 4.0 | For the female body: hip and leg muscles and bones ("Final 3D STL Models", downloaded by Nic 2026-12-28) |
| Drawn for this lab | ours | Rectus abdominis, internal oblique, transversus abdominis, the hip cloth, the muscle fibers |

Credit wording BodyParts3D asks for: "BodyParts3D, © The Database Center for
Life Science licensed under CC Attribution 4.0 International".

Denver also asks (its README) to cite two papers. They go under "More" in the
Menu: Andreassen et al., Scientific Data 2022, doi 10.1038/s41597-022-01905-2,
and Andreassen et al., arXiv 2209.06948.

## The female body (planned)

No free, complete female body was found (searched 2026-12-28), so it is put
together:

| Part | From |
| --- | --- |
| Skin, pelvis | Human Reference Atlas, female |
| Hip and leg muscles and bones | University of Denver, female |
| Abs, upper arm and forearm muscles, and upper body bones | the male model, fitted to the female body |

How the fitting should work: a region already has its own upright frame (its
middle, and how far it leans). The female body gets its own frame for each
region, measured on its own skin, and a length and a width scale. The muscle
model, folds, labels, motions and practice stay the same; only the skin piece,
the placement and the scales differ.

Measured 2026-12-28: the Atlas pelvis and the Denver pelvis are the same size
(both come from the Visible Human Female), so Denver's millimeters turn into
the Atlas's meters by x = 0.531 - X, y = Z - 0.862, z = Y - 0.512 (X, Y, Z in
meters), to within a few millimeters at the pelvis. Denver's toes come out
about 50 mm below the Atlas skin's lowest point, so the legs have to be
fitted to the skin and not just placed.

The switch sits on the card for the whole body ("Male" and "Female"). Changing
it keeps the region a student is in, and lays the layers back.

For high school: the hips and the chest are covered with a cloth. Reproductive
anatomy stays off until a teacher turns it on (still waiting for Nic).

## Left out, on purpose

- Upper arm: chest and back muscles that also reach the arm.
- Forearm: palmaris longus and extensor digiti minimi. The deep muscles are
  shown together, without their own names.

The muscle facts were checked against Texas Tech El Paso's anatomy tables
(https://anatomy.ttuhscep.edu/anatomytables/muscles_alpha.html).
