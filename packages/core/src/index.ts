// @changed-hands/core: the guard every payment path goes through.
// Pure types and decision logic, plus a Guard that orchestrates injected I/O.
export type * from './types';
export { decide, formatAgo, normalizeName, sameAddress, shortAddress } from './decide';
