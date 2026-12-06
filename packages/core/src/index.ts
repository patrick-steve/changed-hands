// @changed-hands/core: the guard every payment path goes through.
// Pure types and decision logic, plus a Guard that orchestrates injected I/O.
export type * from './types';
export { decide, formatAgo, normalizeName, sameAddress, shortAddress, tryNormalizeName } from './decide';
export { FakeNameReader, FakePayer, InMemoryPinStore, fakeTxHash } from './fakes';
export type { FakePayerCall } from './fakes';
export { Guard, GuardInvariantError, PIN_WRITE_FAILED_REASON } from './guard';
export { DEFAULT_CHAIN_ID, NothingToOverrideError, OverrideRejectedError, overrideMessage, verifyOverride } from './override';
export { parsePin, serializePin, toVersion } from './pin';
export type { PinJson } from './pin';
