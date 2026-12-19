// Prints the lanes (e2e/lanes.mjs) as JSON for the cloud checks' matrix, so
// a new lane gets its own computer without editing the workflow.
import { LANES } from './lanes.mjs';
console.log(JSON.stringify([...LANES.map((l) => l.name), 'quiet']));
