# Anatomy lab: where the 3D models come from

Our own record. The lab itself shows only the credit line in its Menu.
The dissection table is in the app (`docs/labs/dissection-lab.md`, not live yet);
`demo/anatomy` packs its models and holds four other ideas.

## What the lab may and may not say

- The credit line names each source and its license, and says "Changed for
  this lab". CC BY 4.0 asks for those three things (license, section 3a).
- Nic, 2026-12-28: the lab does not say that parts of the female body are
  adapted from the male model. It must not claim the opposite either (for
  example "a scan of a real woman").

## Sources

| Source | License | Used for |
| --- | --- | --- |
| BodyParts3D, © The Database Center for Life Science | CC BY 4.0 | Male body: skin, bones, organs, vessels, the external oblique, and every arm and leg muscle |
| Human Reference Atlas 3D Reference Object Library, HuBMAP | CC BY 4.0 | Heart and lungs; the female body's skin (v1.3) and hip bones (pelvis v1.3) |
| Visible Human Female, University of Denver (Andreassen et al., doi 10.56902/COB.vh.2022.1) | CC BY 4.0 | Nothing in the app yet: her bone lengths were checked against it. Kept for the hip region ("Final 3D STL Models", downloaded by Nic 2026-12-28) |
| Drawn for this lab | ours | Rectus abdominis, internal oblique, transversus abdominis, the hip cloth, the muscle fibers |

Credit wording BodyParts3D asks for: "BodyParts3D, © The Database Center for
Life Science licensed under CC Attribution 4.0 International".

Denver also asks (its README) to cite two papers. If a model of theirs goes
into the app, they go under "More" in the Menu: Andreassen et al., Scientific Data 2022, doi 10.1038/s41597-022-01905-2,
and Andreassen et al., arXiv 2209.06948.

## The two bodies

No free, complete female body was found (searched 2026-12-28), so it is put
together:

| Part | From |
| --- | --- |
| Skin, hip bones, sacrum | Human Reference Atlas, female |
| Abs, arm and leg muscles, and every other bone | the male model, fitted to the female body |

`lib/labs/dissection/fit.ts` holds the fitting: height by height, how wide, how
deep and how far over each region sits on the female body, and how the fingers
spread. `regions.mjs` uses it for the models; the lab uses the same numbers for
the folds, handles, names and joints, so nothing is written down twice.

Both models were made standing. `demo/anatomy/pose.mjs` lays the arms down:
each arm is turned at the shoulder, elbow and wrist until it rests on the
table, and the hand is opened flat. When the body is turned over the arms turn
at the shoulder, so the hands rest on the table that way up too. The numbers
end up in `lib/labs/dissection/placed.ts`, which `regions.mjs` writes.

Measured 2026-12-28: the Atlas pelvis and the Denver pelvis are the same size
(both come from the Visible Human Female), so Denver's millimeters turn into
the Atlas's meters by x = 0.531 - X, y = Z - 0.862, z = Y - 0.512 (X, Y, Z in
meters), to within a few millimeters at the pelvis. Denver's toes come out
about 50 mm below the Atlas skin's lowest point.

**Why her leg muscles aren't Denver's:** the scans stop where the muscle does.
The quadriceps end above the kneecap, there is no Achilles tendon, no tendon
reaches the foot, and only one fibularis is there. A student has to see where a
muscle ends, so her legs are fitted like her arms: length and joints from her
own skin, checked against Denver's bones (femur 428 mm fitted, 417 mm scanned).

The switch sits on the card for the whole body ("Male" and "Female"). Changing
it keeps the region a student is in, and lays the layers back.

For high school: the hips are covered with a cloth on both bodies, and the
chest on the female body. Where a cloth is cleared out of the way, the skin
under it goes first. Reproductive anatomy stays off until a teacher turns it on
(still waiting for Nic).

## Left out, on purpose

- Upper arm: chest and back muscles that also reach the arm.
- Forearm: palmaris longus and extensor digiti minimi. The deep muscles are
  shown together, without their own names.
- Thigh: the gluteal muscles, and the tensor fasciae latae with its band down
  the outside. The deep adductors are shown together.
- Lower leg: the small muscles of the foot. The deep muscles are shown together.

The arm bones for the bones lab are packed by `demo/anatomy/bones.mjs` from
BodyParts3D. The small ones are smoothed, because their scans are coarse. Each
key part is marked by hand on the scan, then moved with its bone. The wrist bones
get their names by comparing how far apart they lie with the named scans.

The hip, leg and foot are packed by `demo/anatomy/leg-bones.mjs` the same way.
His bones lie as scanned. Her hip bone is her own (Human Reference Atlas), marked
by itself, with the line between ilium, ischium and pubis that its makers drew;
his is parted by hand at the socket. Her other leg bones are the male model
fitted to her body, and the top of the femur leans (7, 18 and 16 mm) to sit in
her own socket.

The spine and chest are packed by `demo/anatomy/trunk-bones.mjs`. Her sacrum and
coccyx are her own (her coccyx is one piece that curves forward, as in the scan); the rest is the male model, fitted from her sacrum to her neck
(`TRUNK` in `lib/labs/dissection/fit.ts`). His sacrum and coccyx are one scan,
parted by a cut. The cartilage of ribs 8 to 10 is missing from the scans and is
drawn.

The skull is packed by `demo/anatomy/skull-bones.mjs`, with the teeth on the jaws.
All of it is the male model; hers is fitted to her head (`HEAD` in `fit.ts`),
in one piece so no bone changes shape beside another. The seams are where the scans
of two bones meet. The palatine, lacrimal and vomer bones, the inferior nasal
conchae and the hyoid come from the same scans.


The muscle facts were checked against Texas Tech El Paso's anatomy tables
(https://anatomy.ttuhscep.edu/anatomytables/muscles_alpha.html).
