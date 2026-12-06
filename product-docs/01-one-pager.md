# Changed Hands: one-pager

## The line
**75 ENS names change hands every day. Changed Hands makes sure your AI agent never pays the new owner by accident.**

## The problem in plain words
An ENS name like `alice.eth` is how people get paid in crypto: a readable contact instead of a 42-character address. But names are rented. When Alice forgets to renew, the name expires, and after a short wait **anyone can buy it and point it at their own wallet**.

Everyone who still pays "alice.eth" now pays a stranger:
- saved contacts;
- recurring invoices;
- payroll scripts;
- AI agents told "same as last month".

There is no warning, because the name looks exactly the same.

This isn't hypothetical. There's a whole trade built on it, called **dropcatching**: buyers pick expired names that used to receive money, buy them, and collect whatever keeps arriving.

## The proof (live, Ethereum mainnet)
- **About 75 expired .eth names are re-registered every day** since ENSv2 launched on 27 Oct 2026. That's **60% of all new .eth registrations**.
- **Where the previous owner is still on record, 96% went to someone new.**
- **Dropcatchers paid $74.6K in premiums** in 40 days to grab these names, and one paid **$8,041 for `rate.eth`**. People only pay that much for a name when money keeps arriving at it.
- **`mute.eth`, 5 Dec 2026:**
  - re-registered by a stranger (tx `0x3dfc78d7…`);
  - its previous owner's wallet had received **$1,199.88 and $2,241.20 in USDC in October**, after the name had already expired;
  - it now resolves to the new owner.
- **Peer-reviewed** (ACM IMC 2024): **2,633 payments** went to the new owners of re-registered ENS names, **averaging ~$1.9K**, and the average dropcatcher made **$4.7K**.

## Why agents make it urgent
A person paying a friend might notice something odd. An agent never does:
- It resolves the name, gets an address and pays.
- It repeats "same as last month" forever.
- It retries failed payments until they succeed. That is exactly what happens when an expired name comes back to life under a new owner.

As agents take over recurring payments, the dropcatcher's catch grows with every agent that pays by name.

## What Changed Hands does
1. **Pin.** The first time your agent pays a name, Changed Hands records *who owned it*, using ENSv2's built-in version counter.
2. **Check.** Before every later payment it re-reads that counter, and ENSv2 bumps the counter whenever a name is re-registered.
3. **Refuse.** If the name changed hands, the payment is held and you get one prompt: *"alice.eth changed hands 2 days ago. Pay the new owner?"* The agent can't be talked out of it: the guard is code, not a prompt.
4. **Publish.** A 24/7 watcher reads every re-registration on Ethereum mainnet and publishes each one as a public ENS name (`mute.eth.changedhands.eth`). Any wallet or agent can check it with a normal ENS lookup, with nothing to install.

You stay in control. The agent keeps its pins in *your* ENS name through a permission you granted, and one transaction takes that permission back.

## Why now
- **ENSv2 went live on 27 Oct 2026** and gave every name a version counter that changes when the name is re-registered. **Changed Hands is the first product that reads it.** A raw address can't tell you it changed hands; an ENSv2 name can.
- **The pain is on the record:** an open issue on ENS's contracts-v2 repo ([#489](https://github.com/ensdomains/contracts-v2/issues/489), 28 Oct 2026) lists "dropcatching, lookalike addresses, misdirected transfers" as pains of name expiry. The change it proposes helps owners renew. **Changed Hands protects the people paying them.**
- **Agents are starting to pay by name** through x402, ENS payment preferences (ENSIP-31) and agent wallets. The guard has to exist before that volume does.

## Who it's for
- **AI agents and agent-payment SDKs:** a drop-in `safePay()` / `safeResolve()` wrapper.
- **Wallets and screening APIs:** a new risk signal ("this name changed hands since you last paid it") through the public verdict feed.
- **Teams paying vendors, contributors and payroll to ENS names:** recurring payments that never misfire.
- **ENS:** a payer-side safety layer that makes "pay a name" trustworthy in the agent era.

## Partners
- **ENS:** ENS is the product. It reads ENSv2's version counter, stores pins as records under delegated access the owner can revoke, and publishes verdicts as wildcard names.
- **ParticleCS / Bloxchain:** the agent pays from a governed account, so you see on-chain an **allowed** payment to the pinned owner and a **rejected** payment to the changed name.

## The demo moment
The judge scans a QR code and **takes the name from their own phone**. The agent is asked to pay again, and **refuses**, showing the *judge's own address* as the new owner.
