import { decodeEventLog, formatEther, formatUnits, getAddress, labelhash, parseAbi, toEventSelector, zeroAddress } from 'viem';
import { normalize } from 'viem/ens';
import { getEthUsd, getLogs, type RawLog } from './blockscout';
import { cached } from './cache';
import { getClient, getV1Owner } from './chain';
import { BASE_REGISTRAR_V1, ETH_REGISTRAR_V2, ETH_REGISTRY_V2, GRAVEYARD, MIGRATION_CONTROLLER, NAME_WRAPPER_V1 } from './constants';
import { type Hex, InvalidNameError, type MainnetVerdict, NameNotFoundError, UnsupportedNameError } from './types';

const registryEvents = parseAbi([
  'event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)',
  'event LabelReserved(uint256 indexed tokenId, bytes32 indexed labelHash, string label, uint64 expiry, address indexed sender)',
]);
const registrarEvents = parseAbi([
  'event NameRegistered(uint256 indexed tokenId, string label, address owner, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 indexed referrer, uint256 base, uint256 premium)',
]);

const SIG_LABEL_REGISTERED = toEventSelector(registryEvents[0]);
const SIG_LABEL_RESERVED = toEventSelector(registryEvents[1]);
const SIG_NAME_REGISTERED = toEventSelector(registrarEvents[0]);
const SIG_TRANSFER = toEventSelector('Transfer(address,address,uint256)');

/** Tokens whose "payment" is a USD stablecoin (premium is quoted in token units). */
const STABLE_DECIMALS: Record<string, number> = {
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 6, // USDC
};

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

type Registered = { log: RawLog; tokenId: bigint; owner: Hex; expiry: bigint };

function decodeRegistered(logs: RawLog[]): { registered: Registered[]; reserved: RawLog[] } {
  const registered: Registered[] = [];
  const reserved: RawLog[] = [];
  for (const log of logs) {
    const [sig, ...rest] = log.topics;
    if (sig === SIG_LABEL_REGISTERED) {
      const d = decodeEventLog({ abi: registryEvents, eventName: 'LabelRegistered', topics: [sig, ...rest], data: log.data });
      registered.push({ log, tokenId: d.args.tokenId, owner: d.args.owner, expiry: d.args.expiry });
    } else if (sig === SIG_LABEL_RESERVED) {
      reserved.push(log);
    }
  }
  const order = (a: RawLog, b: RawLog) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex;
  registered.sort((a, b) => order(a.log, b.log));
  return { registered, reserved };
}

const NOT_AN_OWNER = new Set<string>(
  [zeroAddress, GRAVEYARD, MIGRATION_CONTROLLER, ETH_REGISTRY_V2, ETH_REGISTRAR_V2, NAME_WRAPPER_V1, BASE_REGISTRAR_V1].map((a) => a.toLowerCase()),
);

/** Last ENSv1 BaseRegistrar holder, for names whose v1 registry entry was cleared. */
async function lastV1TransferRecipient(label: string, before: bigint): Promise<Hex | null> {
  const tokenTopic = labelhash(label);
  const logs = await getLogs({ address: BASE_REGISTRAR_V1, topics: [SIG_TRANSFER, null, null, tokenTopic], toBlock: before });
  logs.sort((a, b) => Number(b.blockNumber - a.blockNumber) || b.logIndex - a.logIndex);
  for (const l of logs) {
    const to = getAddress(`0x${(l.topics[2] ?? '').slice(26)}`) as Hex;
    if (!NOT_AN_OWNER.has(to.toLowerCase())) return to;
  }
  return null;
}

async function premiumToEth(token: Hex, premium: bigint): Promise<string> {
  if (premium === 0n) return '0';
  if (token.toLowerCase() === zeroAddress) return formatEther(premium);
  const decimals = STABLE_DECIMALS[token.toLowerCase()];
  if (decimals === undefined) return '0'; // unknown token: refuse to guess a price
  const usd = Number(formatUnits(premium, decimals));
  const ethUsd = await getEthUsd();
  if (!ethUsd) return '0';
  return (usd / ethUsd).toFixed(6).replace(/\.?0+$/, '') || '0';
}

/**
 * The registrar's NameRegistered for this registration. Single-block RPC query
 * first (cheap, and keeps load off Blockscout's tight keyless rate limit),
 * Blockscout topic query if the public RPC refuses the block as archive data.
 */
async function findPurchase(tokenId: bigint, block: bigint): Promise<RawLog | undefined> {
  const tokenTopic = `0x${tokenId.toString(16).padStart(64, '0')}` as Hex;
  try {
    const logs = await getClient().getLogs({ address: ETH_REGISTRAR_V2, event: registrarEvents[0], args: { tokenId }, fromBlock: block, toBlock: block });
    const l = logs[0];
    if (l) {
      const ts = (await getClient().getBlock({ blockNumber: block })).timestamp;
      return { address: l.address, topics: l.topics as Hex[], data: l.data, blockNumber: block, timeStamp: Number(ts), transactionHash: l.transactionHash, logIndex: l.logIndex };
    }
  } catch {
    /* fall through to Blockscout */
  }
  return (await getLogs({ address: ETH_REGISTRAR_V2, topics: [SIG_NAME_REGISTERED, tokenTopic], fromBlock: block, toBlock: block }))[0];
}

async function computeVerdict(name: string, label: string): Promise<MainnetVerdict> {
  // One indexed query: every ETHRegistry event whose labelHash topic matches.
  const logs = await getLogs({ address: ETH_REGISTRY_V2, topics: [null, null, labelhash(label)] });
  const { registered, reserved } = decodeRegistered(logs);
  if (registered.length === 0 && reserved.length === 0) throw new NameNotFoundError(name);

  const current = registered.at(-1);
  if (!current) return { name, changedHands: false }; // existed in v1, not (re)registered in v2 yet

  const hadPrior = registered.length > 1 || reserved.length > 0;
  if (!hadPrior) return { name, changedHands: false, newOwner: current.owner };

  // The registrar's NameRegistered (same block, same tokenId) gives us the
  // payer-visible owner and premium; its absence means a migration, not a sale.
  const purchase = await findPurchase(current.tokenId, current.log.blockNumber);
  if (!purchase) return { name, changedHands: false, newOwner: current.owner };
  const sale = decodeEventLog({ abi: registrarEvents, eventName: 'NameRegistered', topics: purchase.topics as [Hex, ...Hex[]], data: purchase.data });
  const newOwner = getAddress(sale.args.owner) as Hex;

  const prior = registered.at(-2);
  let previousOwner: Hex | null = prior ? (getAddress(prior.owner) as Hex) : null;
  if (!previousOwner || NOT_AN_OWNER.has(previousOwner.toLowerCase())) previousOwner = await getV1Owner(label);
  if (previousOwner && NOT_AN_OWNER.has(previousOwner.toLowerCase())) previousOwner = null;
  if (!previousOwner) previousOwner = await lastV1TransferRecipient(label, current.log.blockNumber);

  const sameOwner = previousOwner?.toLowerCase() === newOwner.toLowerCase();
  return {
    name,
    changedHands: !sameOwner,
    ...(previousOwner ? { previousOwner } : {}),
    newOwner,
    reRegisteredTx: purchase.transactionHash,
    reRegisteredAt: purchase.timeStamp,
    premiumEth: await premiumToEth(sale.args.paymentToken as Hex, sale.args.premium),
  };
}

/**
 * Did this .eth name change hands? Cached for 5 minutes per name.
 * @throws InvalidNameError | UnsupportedNameError | NameNotFoundError | UpstreamError
 */
export async function getVerdict(input: string): Promise<MainnetVerdict> {
  const { name, label } = parseEthName(input);
  return cached(`verdict:${name}`, () => computeVerdict(name, label));
}
