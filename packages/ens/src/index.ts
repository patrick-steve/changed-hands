// @changed-hands/ens: ENSv2 reads and writes via viem.
export type * from './core-types';
export { MAINNET, SEPOLIA, UNIVERSAL_RESOLVER, addressesFor } from './addresses';
export type { EnsV2Addresses } from './addresses';
export {
  RegistryStatus,
  UnsupportedNameError,
  labelId,
  snapshotFromState,
  splitEthName,
  versionFromResource,
} from './state';
export type { RegistryState } from './state';
export { createNameReader, isRevert } from './reader';
export type { EnsReadClient, LabelLocation, NameReaderOptions, RegistryFor } from './reader';
