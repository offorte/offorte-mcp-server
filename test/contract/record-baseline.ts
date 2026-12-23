/**
 * Records the contract of the built server in baseline.json. The same code gives the same file.
 * Run: pnpm build && node --import tsx test/contract/record-baseline.ts
 */
import { writeFileSync } from 'node:fs';
import { BASELINE_FILE, recordContract } from './harness.js';

writeFileSync(BASELINE_FILE, await recordContract());
console.error(`Recorded the contract in ${BASELINE_FILE}`);
