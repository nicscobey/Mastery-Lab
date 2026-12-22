// Prints the cloud checks' lanes as JSON for the workflow's matrix (every
// lane in e2e/lanes.mjs but the Mac-only one), so a new lane gets its own
// computer without editing the workflow.
import { cloudLanes } from './lanes.mjs';
console.log(JSON.stringify(cloudLanes()));
