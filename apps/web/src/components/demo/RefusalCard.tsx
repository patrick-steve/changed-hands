// The REFUSED card: the product moment. Presentation only, so the landing hero (-ab) can render it
// with sample props; the demo passes live data from PayResult.
"use client";

import type { Hex } from "./types";
import { Button, ChainLink, Stamp, cx, short, shortenInline } from "./ui";
import { SEPOLIA } from "./copy";

export interface RefusalParty {
  /** Who this is, in words: "Alice", "You". */
  label: string;
  address: Hex;
  version: number;
}

export interface RefusalCardProps {
  name: string;
  /** Headline sentence from the API, e.g. "alice-7k2q.soter-demo.eth changed hands 40 seconds ago." */
  reason: string;
  pinned: RefusalParty;
  current: RefusalParty;
  reRegistrationTx?: Hex;
  /** Bloxchain governed account outcome. Omit to hide the row (CLAIMS.M4). */
  governance?: { status: "allowed" | "rejected"; txHash: Hex; reason?: string };
  governanceLabel?: string;
  /** Shown in the governance row when there was no on-chain attempt (governance omitted). */
  governanceNote?: string;
  explorer?: string;
  /** Link party addresses to the explorer. Off for stand-in addresses that exist nowhere. */
  linkParties?: boolean;
  /** Show the Pay new owner / Cancel actions. Off for a static hero. */
  actions?: boolean;
  onOverride?: () => void;
  onCancel?: () => void;
  overrideBusy?: boolean;
  /** Set after the human resolves it, e.g. "Cancelled. Nothing was paid." */
  resolution?: string;
  className?: string;
}

export function RefusalCard({
  name,
  reason,
  pinned,
  current,
  reRegistrationTx,
  governance,
  governanceLabel = "Governed account",
  governanceNote,
  explorer = SEPOLIA,
  linkParties = true,
  actions = false,
  onOverride,
  onCancel,
  overrideBusy,
  resolution,
  className,
}: RefusalCardProps) {
  return (
    <article
      aria-label={`Payment to ${name} refused`}
      className={cx("ch-refusal overflow-hidden rounded-lg border border-refuse/35 bg-paper", className)}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-refuse/20 bg-refuse-tint px-5 py-4">
        <Stamp kind="refused" size="lg" />
        <p className="min-w-0 flex-1 basis-60 text-[17px] leading-snug text-ink">{sentence(reason)}</p>
      </header>

      <dl className="divide-y divide-line px-5 text-[15px]">
        <PartyRow term="Pinned owner" party={pinned} explorer={explorer} link={linkParties} />
        <PartyRow term="Owner now" party={current} explorer={explorer} link={linkParties} emphasise />
        {reRegistrationTx && (
          <Row term="Re-registered in">
            <ChainLink value={reRegistrationTx} explorer={explorer} />
          </Row>
        )}
        {!governance && governanceNote && (
          <Row term={governanceLabel}>
            <span className="text-[15px] text-muted">{governanceNote}</span>
          </Row>
        )}
        {governance && (
          <Row term={governanceLabel}>
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <Stamp kind={governance.status === "rejected" ? "rejected" : "allowed"} />
              {governance.reason && (
                <span className="font-mono text-[13px] text-muted" title={governance.reason}>
                  {governance.status === "rejected" ? `reverted: ${shortenInline(governance.reason)}` : governance.reason}
                </span>
              )}
              <ChainLink
                value={governance.txHash}
                explorer={explorer}
                prefix="tx"
                fragment={governance.status === "rejected" ? "eventlog" : undefined}
              />
            </span>
          </Row>
        )}
      </dl>

      {actions && !resolution && (
        <footer className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4">
          <Button variant="secondary" onClick={onOverride} busy={overrideBusy}>
            Pay new owner
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={overrideBusy}>
            Cancel
          </Button>
          <p className="basis-full text-[13px] text-muted">
            Paying the new owner needs your approval as the agent&apos;s owner.
          </p>
        </footer>
      )}
      {resolution && (
        <footer className="border-t border-line px-5 py-3 text-[15px] text-muted">{resolution}</footer>
      )}
    </article>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[9.5rem_1fr] sm:items-baseline sm:gap-4">
      <dt className="text-[13px] text-muted">{term}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function PartyRow({
  term,
  party,
  explorer,
  link,
  emphasise,
}: {
  term: string;
  party: RefusalParty;
  explorer: string;
  link: boolean;
  emphasise?: boolean;
}) {
  return (
    <Row term={term}>
      <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className={cx("font-medium", emphasise ? "text-refuse" : "text-ink")}>{party.label}</span>
        {link ? (
          <ChainLink value={party.address} kind="address" explorer={explorer} label={short(party.address)} />
        ) : (
          <span className="font-mono text-[13px] text-ink">{short(party.address)}</span>
        )}
        <span className="font-mono text-[13px] text-muted">version {party.version}</span>
      </span>
    </Row>
  );
}

/** API reasons may arrive without final punctuation ("… changed hands just now"). */
function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}
