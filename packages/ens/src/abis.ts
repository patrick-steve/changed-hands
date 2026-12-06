// Minimal ABI fragments, taken from the verified Sepolia sources
// (contracts-v2 tag v2-mainnet-deployment-1, see spike.md section A).
import { parseAbi } from 'viem';

/** EnhancedAccessControl errors shared by registries and the PermissionedResolver. */
const eacErrors = [
  'error EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)',
  'error EACCannotGrantRoles(uint256 resource, uint256 roleBitmap, address account)',
  'error EACCannotRevokeRoles(uint256 resource, uint256 roleBitmap, address account)',
  'error EACRootResourceNotAllowed()',
  'error EACInvalidRoleBitmap(uint256 roleBitmap)',
  'error EACInvalidAccount()',
] as const;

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

/** PermissionedRegistry / UserRegistry writes used by the demo registry and setup. */
export const registryWriteAbi = parseAbi([
  'struct Grant { address account; uint256 roleBitmap; }',
  'function initialize(Grant[] grants)',
  'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)',
  'function unregister(uint256 anyId)',
  'function setSubregistry(uint256 anyId, address registry)',
  'function setResolver(uint256 anyId, address resolver)',
  'function setParent(address parent, string label)',
  'function getParent() view returns (address parent, string label)',
  'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
  'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
  'error LabelAlreadyRegistered(string label)',
  'error LabelAlreadyReserved(string label)',
  'error LabelExpired(uint256 tokenId)',
  'error CannotSetPastExpiry(uint64 expiry)',
  ...eacErrors,
]);

/** Per-user PermissionedResolver (EAC-scoped record setters). */
export const permissionedResolverAbi = parseAbi([
  'struct Grant { address account; uint256 roleBitmap; }',
  'function initialize(Grant[] grants, bytes[] calls)',
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function setText(bytes name, string key, string value)',
  'function grantSetterRoles(bytes setter, address account) returns (bool)',
  'function revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)',
  'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
  'function roles(uint256 resource, address account) view returns (uint256)',
  'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
  'function resolve(bytes name, bytes data) view returns (bytes)',
  'error InvalidEVMAddress(bytes addressBytes)',
  'error UnsupportedResolverProfile(bytes4 selector)',
  ...eacErrors,
]);

/** VerifiableFactory: CREATE2 proxies; the salt is mixed with msg.sender. */
export const verifiableFactoryAbi = parseAbi([
  'function deployProxy(address implementation, uint256 salt, bytes data) returns (address)',
  'function predictProxyAddress(address sender, uint256 salt) view returns (address)',
]);

/** ETHRegistrar (2LD commit/reveal, ERC-20 payment). */
export const ethRegistrarAbi = parseAbi([
  'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function commitmentAt(bytes32 commitment) view returns (uint64)',
  'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)',
  'function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)',
  'function isAvailable(string label) view returns (bool)',
  'function MIN_COMMITMENT_AGE() view returns (uint64)',
  'function MIN_REGISTER_DURATION() view returns (uint64)',
  'error CommitmentTooNew(bytes32 commitment, uint64 validFrom, uint64 blockTimestamp)',
  'error CommitmentTooOld(bytes32 commitment, uint64 validTo, uint64 blockTimestamp)',
  'error DurationTooShort(uint64 duration, uint64 minDuration)',
  'error NameNotAvailable(string label)',
  'error UnexpiredCommitmentExists(bytes32 commitment)',
  'error SafeERC20FailedOperation(address token)',
]);

/** MockUSDC (MockERC20): `mint` is public. */
export const mockErc20Abi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
]);

/** ENS Universal Resolver: resolve(dnsName, calldata) → (result, resolver). */
export const universalResolverAbi = parseAbi([
  'function resolve(bytes name, bytes data) view returns (bytes, address)',
]);

/** Resolver profiles used to build/decode resolver calldata. */
export const addrResolverAbi = parseAbi(['function addr(bytes32 node) view returns (address)']);
export const textResolverAbi = parseAbi(['function text(bytes32 node, string key) view returns (string)']);
