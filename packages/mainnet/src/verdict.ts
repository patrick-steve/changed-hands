import { decodeEventLog, formatEther, formatUnits, getAddress, hexToBigInt, labelhash, parseAbi, toEventSelector, zeroAddress } from 'viem';
import { normalize } from 'viem/ens';
import { getBensDomain, getEthUsd, getTokenMint, getV1TokenHolder, type Mint } from './blockscout';
import { guarded } from './boundary';
import { cached } from './cache';
import { getReceiptClients, getRegistryState, getV1Expiry, getV1Owner, STATUS } from './chain';
import { CACHE_TTL_MS, ETH_REGISTRAR_V2, ETH_REGISTRY_V2, GRAVEYARD, MIGRATION_CONTROLLER, NAME_WRAPPER_V1 } from './constants';
import { type Hex, InvalidNameError, type MainnetVerdict, NameNotFoundError, UnsupportedNameError } from './types';

const registrarEvents = parseAbi([
  'event NameRegistered(uint256 indexed tokenId, string label, address owner, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 indexed referrer, uint256 base, uint256 premium)',
]);
const SIG_NAME_REGISTERED = toEventSelector(registrarEvents[0]);

/** Registrations by payment token that quote the premium in USD (value = token units). */
const STABLE_DECIMALS: Record<string, number> = {
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 6, // USDC
};

/** How many token versions (role changes bump them) to walk back looking for registrations. */
const MAX_VERSION_WALK = 6;
const NOT_FOUND_TTL_MS = 60_000;
const VERSION_MASK = 0xffffffffn;

/** Returns the 2LD label for `label.eth`, or throws a typed error. */
export function parseEthName(input: string): { name: string; label: string } {
  const trimmed = (input ?? '').trim();
  if (!trimmed) throw new InvalidNameError(String(input), 'empty');
  let name: string;
  try {
    name = normalize(trimmed);
  } catch (e) {
    throw new InvalidNameError(trimmed, (e as Error).message);
  }
  const parts = name.split('.');
  if (parts.length !== 2 || parts[1] !== 'eth' || !parts[0]) throw new UnsupportedNameError(name);
  return { name, label: parts[0] };
}

const NOT_AN_OWNER = new Set<string>(
  [zeroAddress, GRAVEYARD, MIGRATION_CONTROLLER, ETH_REGISTRY_V2, ETH_REGISTRAR_V2, NAME_WRAPPER_V1].map((a) => a.toLowerCase()),
);
const realOwner = (a?: Hex | null): Hex | null => (a && !NOT_AN_OWNER.has(a.toLowerCase()) ? (getAddress(a) as Hex) : null);

interface Registration {
  mint: Mint;
  owner: Hex;
  paymentToken: Hex;
  premium: bigint;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Receipt from the primary RPC, then each fallback provider. Public nodes
 * intermittently answer null for a mined tx, which viem reports as
 * TransactionReceiptNotFoundError and does not retry on its own.
 */
async function getReceipt(hash: Hex) {
  let last: unknown;
  const clients = getReceiptClients();
  for (let i = 0; i < clients.length + 1; i++) {
    try {
      return await clients[i % clients.length].getTransactionReceipt({ hash });
    } catch (e) {
      last = e;
      if (i < clients.length) await sleep(250);
    }
  }
  throw last;
}

/**
 * Was this token minted by a purchase through the ETHRegistrar? Reads the mint
 * tx receipt (any age: receipts are not archive state) and looks for the
 * registrar's NameRegistered for exactly this token id. A mint without one is
 * a migration from ENSv1 or a token regeneration, not a registration.
 */
async function registrationOf(tokenId: bigint): Promise<Registration | null> {
  const mint = await getTokenMint(tokenId);
  if (!mint) return null;
  const receipt = await getReceipt(mint.txHash);
  const topicId = `0x${tokenId.toString(16).padStart(64, '0')}`;
  const log = receipt.logs.find(
    (l) => l.address.toLowerCase() === ETH_REGISTRAR_V2.toLowerCase() && l.topics[0] === SIG_NAME_REGISTERED && l.topics[1] === topicId,
  );
  if (!log) return null;
  const d = decodeEventLog({ abi: registrarEvents, eventName: 'NameRegistered', topics: log.topics as [Hex, ...Hex[]], data: log.data });
  return { mint, owner: getAddress(d.args.owner) as Hex, paymentToken: d.args.paymentToken as Hex, premium: d.args.premium };
}

/**
 * Holder of an expired/migrated ENSv1 name: the last holder of its v1 token
 * first, then the live registry owner, then BENS history. The registry owner
 * alone is not enough: it can be the contract that registered the name years
 * ago (mute.eth and rate.eth both still show their 2021 registrant there).
 */
async function previousV1Owner(label: string): Promise<Hex | null> {
  const holder = realOwner(await getV1TokenHolder(hexToBigInt(labelhash(label))));
  if (holder) return holder;
  const live = realOwner(await getV1Owner(label));
  if (live) return live;
  const bens = await getBensDomain(`${label}.eth`);
  return realOwner(bens?.owner) ?? realOwner(bens?.wrappedOwner) ?? realOwner(bens?.registrant);
}

/** Approximate: USDC premium at today's ETH price. undefined when it cannot be priced. */
async function premiumToEth(token: Hex, premium: bigint): Promise<string | undefined> {
  if (premium === 0n) return '0';
  if (token.toLowerCase() === zeroAddress) return formatEther(premium);
  const decimals = STABLE_DECIMALS[token.toLowerCase()];
  if (decimals === undefined) return undefined; // unknown token: do not guess a price
  const usd = Number(formatUnits(premium, decimals));
  let ethUsd: number | null = null;
  try {
    ethUsd = await getEthUsd();
  } catch {
    /* a price outage must never fail the verdict */
  }
  if (!ethUsd) return undefined;
  return (usd / ethUsd).toFixed(6).replace(/.?0+$/, '') || '0';
}

const premiumField = (p: string | undefined) => (p === undefined ? {} : { premiumEth: p });

async function computeVerdict(name: string, label: string): Promise<MainnetVerdict> {
  const [state, v1Expiry] = await Promise.all([getRegistryState(label), getV1Expiry(label)]);
  const everInV2 = state.expiry > 0 || state.latestOwner.toLowerCase() !== zeroAddress;
  if (!everInV2 && v1Expiry === 0) throw new NameNotFoundError(name);
  if (state.status !== STATUS.REGISTERED) return { name, changedHands: false }; // reserved or lapsed: nobody new yet

  // Walk token versions downwards: newest registration first, then the one before it.
  const found: Registration[] = [];
  const top = state.tokenId & VERSION_MASK;
  const base = state.tokenId & ~VERSION_MASK;
  for (let i = 0n; i < BigInt(MAX_VERSION_WALK) && i <= top && found.length < 2; i++) {
    const reg = await registrationOf(base | (top - i));
    if (reg) found.push(reg);
  }
  const [current, prior] = found;
  if (!current) return { name, changedHands: false, newOwner: realOwner(state.latestOwner) ?? undefined };
  if (!prior && v1Expiry === 0) return { name, changedHands: false, newOwner: current.owner };

  const previousOwner = prior ? realOwner(prior.owner) : await previousV1Owner(label);
  // prior.owner is the owner at that earlier purchase, not the holder at expiry.
  const sameOwner = previousOwner?.toLowerCase() === current.owner.toLowerCase();
  return {
    name,
    changedHands: !sameOwner,
    ...(previousOwner ? { previousOwner } : {}),
    newOwner: current.owner,
    reRegisteredTx: current.mint.txHash,
    reRegisteredAt: current.mint.at,
    ...premiumField(await premiumToEth(current.paymentToken, current.premium)),
  };
}

/**
 * Did this .eth name change hands? Cached for 5 minutes per name.
 * @throws InvalidNameError | UnsupportedNameError | NameNotFoundError | UpstreamError
 */
export async function getVerdict(input: string): Promise<MainnetVerdict> {
  const { name, label } = parseEthName(input);
  type Result = { verdict: MainnetVerdict } | { notFound: NameNotFoundError };
  const r = await guarded(() =>
    cached<Result>(
      `verdict:${name}`,
      async () => {
        try {
          return { verdict: await computeVerdict(name, label) };
        } catch (e) {
          if (e instanceof NameNotFoundError) return { notFound: e };
          throw e;
        }
      },
      // Garbage names are remembered briefly so they don't each cost 2 RPC calls.
      (res) => ('notFound' in res ? NOT_FOUND_TTL_MS : CACHE_TTL_MS),
    ),
  );
  if ('notFound' in r) throw r.notFound;
  return r.verdict;
}
