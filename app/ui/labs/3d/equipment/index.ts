import { BURETTE_EQUIPMENT } from "./burette/index";
import { DROPPER_EQUIPMENT } from "./dropper/index";
import { FLASK_EQUIPMENT } from "./flask/index";
import { GOGGLES_EQUIPMENT } from "./goggles/index";
import { PIPETTE_EQUIPMENT } from "./pipette/index";
import { REAGENT_BOTTLE_EQUIPMENT } from "./reagent-bottle/index";
import type { Equipment } from "./types";

// The shared equipment library (docs/labs/lab-framework.md §2, §8): every piece the labs use so far.
export const EQUIPMENT: Equipment[] = [GOGGLES_EQUIPMENT, REAGENT_BOTTLE_EQUIPMENT, PIPETTE_EQUIPMENT, DROPPER_EQUIPMENT, FLASK_EQUIPMENT, BURETTE_EQUIPMENT];
