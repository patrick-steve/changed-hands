// The page's story copy in one place: -77 Pass 5 (coordination/STEERING.md), picked by the user, 6 Dec.
// -77 owns the words; the landing session owns the slots. No string here is a new claim.

export const TITLE = "Don't let your agent pay a stranger.";
export const TAGLINE = "Know who you're paying.";
export const DESCRIPTION =
  "About 75 expired ENS names are re-registered by someone new every day. Soter checks who owns the name before your AI agent pays, and asks you if it changed. Know who you're paying.";

export const STORY = {
  hero: {
    pill: "For AI agents that pay ENS names (usernames like alice.eth)",
    lede: "You pay alice.eth every month. Say Alice forgets to renew and a stranger registers the name. Your AI agent keeps paying alice.eth, now to the stranger. Soter stops that payment and asks you.",
    secondary: "How Soter stops it",
  },

  /** Above the fold: the problem in three frames. No addresses, no links (alice.eth is a real name). */
  strip: {
    label:
      "Example, in three frames. One: your agent pays alice.eth 5 USDC and it is sent to Alice. Two: alice.eth expires and a stranger registers it. Three: your agent tries to pay alice.eth 5 USDC again; Soter refuses because the name has a new owner, and asks you.",
    frames: [
      { say: "Your agent pays Alice", left: "Pay alice.eth 5 USDC", right: "✓ Sent to Alice" },
      { say: "The name changes hands", left: "alice.eth expired", right: "Registered by a stranger" },
      { say: "Soter stops the next one", left: "Pay alice.eth 5 USDC", right: "new owner. Asking you." },
    ],
  },

  why: {
    title: "About 75 expired .eth names get a new owner every day.",
    lede: "When an ENS name expires, anyone can register it. Most go to someone new. People sometimes notice the new address. Agents don't: they pay “the same as last time”.",
    figures: [
      { value: "~75", label: "expired .eth names re-registered every day" },
      { value: "96%", label: "went to someone new, where the old owner is on record" },
      { value: "2,633", label: "payments already sent to a name's new owner: about $5M in total (~$1.9K each)" },
    ],
    source:
      "Re-registrations: our count of ENSv2 mainnet registrations, 27 Oct to 5 Dec 2026. Payments: Muzammil et al., ACM IMC 2024.",
    receiptEyebrow: "Re-registered on 5 Dec",
  },

  how: {
    title: "How Soter stops it.",
    steps: [
      { title: "Remembers who you paid", body: "The first time your agent pays a name, Soter notes who owns it." },
      { title: "Checks before every payment", body: "Each later payment looks the name up again and compares the owner." },
      {
        title: "Refuses and asks you",
        body: "If the owner changed, the money stays put until you decide. No prompt can talk the agent past it.",
      },
    ],
    more: "What's under the hood",
  },

  tryIt: {
    title: "Check any name you pay.",
    lede: "Type any .eth name. Soter reads its history from Ethereum mainnet and tells you if it changed hands.",
    /** -a9, judge review: from /api/check?name=rate.eth (re-registered 29 Nov 2026 UTC). The API's premiumEth
     *  moves with the ETH price (5.59 to 5.66 on 7 Dec), so the page rounds it. */
    example: "rate.eth was re-registered on 29 Nov with a premium of about 5.6 ETH: someone paid extra to take it early.",
  },

  demo: {
    title: "Now try to steal a name.",
    line: "Our agent pays Alice by her ENS name. Take the name, then ask it to pay again. No wallet, a few minutes.",
  },

  /** "Use it today" (-a9). Copy approved by -77; every item is gated in CLAIMS.INTEGRATIONS. */
  useIt: {
    title: "Use it today.",
    lede: "From one click to one line of code.",
    page: { title: "Check a name", body: "Open a page for any .eth name and share the link." },
    api: { title: "Call one URL", body: "One GET request returns whether the name changed hands. Works from any app." },
    mcp: {
      title: "Add to Claude",
      body: "Give Claude, or any assistant that supports MCP, a tool to check a name before it pays.",
      steps: ["In Claude, open Settings, then Connectors.", "Choose Add custom connector and paste the URL.", "Ask: “Is rate.eth safe to pay?”"],
    },
    sdk: {
      title: "Build it in",
      body: "Route your agent's payments through the guard. It refuses when the name changed hands.",
      code: 'const result = await guard.safePay("alice.eth", "5");',
      link: "Setup in the README",
    },
  },

  builders: {
    title: "Under the hood.",
  },
} as const;
