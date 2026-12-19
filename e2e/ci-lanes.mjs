// Prints the cloud checks' shards as JSON for the workflow's matrix: each
// lane (e2e/lanes.mjs), or each part of a lane split in CLOUD_PARTS. A new
// lane gets its own computer without editing the workflow.
import { cloudShards } from './lanes.mjs';
console.log(JSON.stringify(cloudShards()));
