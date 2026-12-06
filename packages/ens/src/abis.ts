// Minimal ABI fragments, taken from the verified Sepolia sources
// (contracts-v2 tag v2-mainnet-deployment-1, see spike.md section A).
import { parseAbi } from 'viem';

/**
 * PermissionedRegistry reads. ETHRegistry and every UserRegistry proxy share
 * this interface. `getState` returns everything the reader needs in one call.
 */
export const registryReadAbi = parseAbi([
  'struct State { uint8 status; uint64 expiry; address latestOwner; uint256 tokenId; uint256 resource; }',
  'function getState(uint256 anyId) view returns (State state)',
  'function getResource(uint256 anyId) view returns (uint256)',
  'function getOwner(uint256 anyId) view returns (address)',
  'function getSubregistry(string label) view returns (address)',
  'function getResolver(string label) view returns (address)',
]);

/** ENS Universal Resolver: resolve(dnsName, calldata) → (result, resolver). */
export const universalResolverAbi = parseAbi([
  'function resolve(bytes name, bytes data) view returns (bytes, address)',
]);

/** Resolver profile used to build/decode the Universal Resolver calldata. */
export const addrResolverAbi = parseAbi(['function addr(bytes32 node) view returns (address)']);
