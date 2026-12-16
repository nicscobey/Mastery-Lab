import { BALANCE_EQUIPMENT } from "./balance/index";
import { BEAKER_EQUIPMENT } from "./beaker/index";
import { BURETTE_EQUIPMENT } from "./burette/index";
import { DROPPER_EQUIPMENT } from "./dropper/index";
import { FLASK_EQUIPMENT } from "./flask/index";
import { GOGGLES_EQUIPMENT } from "./goggles/index";
import { GRADUATED_CYLINDER_EQUIPMENT } from "./graduated-cylinder/index";
import { METAL_SAMPLE_EQUIPMENT } from "./metal-sample/index";
import { PIPETTE_EQUIPMENT } from "./pipette/index";
import { REAGENT_BOTTLE_EQUIPMENT } from "./reagent-bottle/index";
import { SAMPLE_DISH_EQUIPMENT } from "./sample-dish/index";
import { WASH_BOTTLE_EQUIPMENT } from "./wash-bottle/index";
import type { Equipment } from "./types";

// The shared equipment library (docs/labs/lab-framework.md §2, §8): every piece the labs use so far.
export const EQUIPMENT: Equipment[] = [GOGGLES_EQUIPMENT, REAGENT_BOTTLE_EQUIPMENT, PIPETTE_EQUIPMENT, DROPPER_EQUIPMENT, FLASK_EQUIPMENT, BURETTE_EQUIPMENT, BALANCE_EQUIPMENT, GRADUATED_CYLINDER_EQUIPMENT, BEAKER_EQUIPMENT, WASH_BOTTLE_EQUIPMENT, SAMPLE_DISH_EQUIPMENT, METAL_SAMPLE_EQUIPMENT];
