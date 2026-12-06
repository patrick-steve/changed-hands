# Changed Hands: design system

Tokens live in `src/app/globals.css` (owned by the landing session). Use the Tailwind utilities or the `--ch-*` variables; never hard-code a hex.

## Visual theme
**A payment ledger.** Light paper, near-black ink, monospace for everything on-chain (names, addresses, hashes, version numbers), verdicts as stamped labels. Scene: a judge at a hackathon table, laptop or projector in a bright hall, reading fast; a phone in the other hand after scanning the QR code. Bright rooms and projectors wash out dark UI and thin type, so the page is light, high-contrast and set large.

Colour strategy: **restrained**. Neutrals carry 90%+ of every screen. Colour means state: green pays, vermilion refuses, amber warns. The green doubles as the one action colour.

## Colour
| Token | Tailwind | Hex | Use |
|---|---|---|---|
| `--ch-paper` | `bg-paper` | #f8f8f8 | page ground |
| `--ch-surface` | `bg-surface` | #eeeeee | panels, alternate section ground |
| `--ch-ink` | `text-ink` | #0a0a0a | text, hairlines (at 12%), icons |
| `--ch-muted` | `text-muted` | #6a6a6a | labels, meta, timestamps only (4.5:1) |
| `--ch-line` | `border-line` | ink 12% | the one hairline |
| `--ch-allow` | `text-allow` | #1f6b3a | ALLOWED, paid, buttons, links, focus |
| `--ch-refuse` | `text-refuse` | #b5321b | REFUSED, changed hands |
| `--ch-warn` | `text-warn` | #8a5a00 | warn verdict, pending |
| `--ch-*-tint` | `bg-allow-tint` ... | | stamp and row backgrounds behind verdict text |
| `--ch-inv-*` | `bg-inv-paper` ... | #0a0a0a / #171717 / #f8f8f8 | the one dark band |

Never violet. Never colour alone for a verdict: the word is always there.

## Typography
- **Epilogue** (display and text). Headlines weight 400 (500 at most), tracking -3.5% (-4.5% at hero size). Text 400, buttons and labels 500. No 700.
- **JetBrains Mono** 400/500 for ENS names, addresses (`0x86A4…6688`), tx hashes, version numbers, code (`safePay()`).
- Sentence case everywhere, including mono labels. No tracked capitals or small caps. The stamped verdicts ALLOWED / REFUSED are the one all-caps exception: they are stamps, not labels.
- Body 16px / 1.6 minimum; labels 13px; nothing smaller. Lines at most ~62 characters.

## Shape and depth
- Radius sharp: 4px controls and stamps, 6px panels, 8px cards and windows.
- Depth by ground change and one 1px hairline. No shadows except the product window (one soft shadow), no glass, no gradients on text.

## Components
- **Verdict stamp:** mono 13px/500, uppercase word, 1px border in the verdict colour, tint background, 4px radius. `ALLOWED` green, `REFUSED` vermilion, `WARN` amber.
- **Ledger row:** name (mono) · amount · to-address (mono, truncated middle) · stamp, divided by the hairline.
- **Buttons:** one filled green primary, one secondary (ink outline). 44px tall, 16px label. A verb plus an object ("Try the live demo").
- **Hash links:** mono, underline on hover, open Etherscan in a new tab.

## Motion
Ease-out quart/expo, 180 to 400ms. No bounce. Everything rests under `prefers-reduced-motion`.
