# Changed Hands: product context

Sources: `README.md`, `product-docs/01-one-pager.md`, `product-docs/02-problem-and-proof.md`, the internal positioning doc. Numbers on any surface must match `product-docs/02-problem-and-proof.md` exactly; nothing is invented.

## Register
- `/` (landing): **brand**. The design is the pitch.
- `/demo`: **product**. The design serves one task: watch the agent pay, take the name, watch it refuse.

## What it is
A payment guard for AI agents that pay ENS names. The first time an agent pays a name it **pins** the owner (ENSv2 version counter); every later payment **checks** the version; if the name changed hands it **refuses** and asks the human; every mainnet re-registration is **published** as a public ENS name (`<name>.changedhands.eth`).

## Users
- **Hackathon judges** (ENS, ParticleCS/Bloxchain, ETHGlobal finalist round), on a laptop or projected, sometimes on a phone after scanning a QR code. They give each project a few minutes and want: what it is, is it real, does it work right now.
- **Agent and wallet developers** who would drop in `safePay()` / `safeResolve()`.
- **Teams paying vendors, contributors and payroll to ENS names.**

## The one job of each surface
- Landing: in five seconds, "agents pay strangers when ENS names expire and get re-registered; this stops it; it's live". Then send them to `/demo`.
- Demo: let a judge take a name from their own phone and watch the agent refuse.

## Brand personality
Exact, sure, evidential. A ledger, not a siren. It reads like an incident report written by someone careful: real names, real hashes, real dollar amounts, dates.

## Tone rules
- Lead with the proof (`mute.eth`, 5 Dec 2026, $3,441 in USDC), mechanism after.
- "Refuses and asks you": the human stays in control.
- ENS looks **better** for this, never "broken". ENSv2 made this checkable; Changed Hands is the first to read the signal.
- Words: pin, check, refuse, publish, changed hands, version, the new owner, same as last month, dropcatcher.
- Never "$4,700 per payment" or "$12.4M"; use ~$1.9K per payment and $4.7K per dropcatcher.

## Anti-references
- Crypto neon on black, glowing gradients, 3D coins, "web3" violet.
- Fear marketing: red alarm pages, skulls, hacker hoodies.
- SaaS-cream template: three identical icon cards, hero metrics, testimonials we don't have.

## Accessibility
- WCAG AA text contrast on every ground; verdicts never colour-only (label text ALLOWED / REFUSED always present).
- Works with no wallet, keyboard reachable, reduced motion respected, readable when projected and at 390px.
