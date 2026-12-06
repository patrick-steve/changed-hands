// Right rail: live state, always visible. Name card (big ENSv2 version), Pin card, governed-account
// ledger (the Bloxchain judge's checklist), owner controls.
"use client";

import { useEffect, useRef, useState } from "react";
import { CLAIMS } from "./copy";
import type { Demo, LedgerRow } from "./useDemo";
import { Button, ChainLink, Skeleton, Stamp, ago, cx, short, shortenInline, toMs } from "./ui";

function Panel({ title, sub, children, className }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-md border border-line bg-paper", className)}>
      <header className="border-b border-line px-4 py-2.5">
        <h2 className="text-[15px] font-medium text-ink">{title}</h2>
        {sub && <p className="text-[13px] text-muted">{sub}</p>}
      </header>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

/** The ENSv2 version as a ticket number. Ticks with a short roll when it changes. */
export function VersionNumeral({ value, size = "lg" }: { value: number; size?: "lg" | "xl" }) {
  const [shown, setShown] = useState(value);
  const [prev, setPrev] = useState<number | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      setShown(value);
      return;
    }
    if (value === shown) return;
    setPrev(shown);
    setShown(value);
    const t = setTimeout(() => setPrev(null), 700);
    return () => clearTimeout(t);
  }, [value, shown]);
  return (
    <span
      className={cx(
        "ch-version relative inline-grid overflow-hidden font-mono font-medium leading-none tracking-[-0.04em] tabular-nums",
        size === "xl" ? "text-[112px]" : "text-[76px]",
      )}
      aria-live="polite"
      aria-label={`version ${shown}`}
    >
      {prev !== null && (
        <span aria-hidden className="ch-version-out col-start-1 row-start-1">
          {prev}
        </span>
      )}
      <span className={cx("col-start-1 row-start-1", prev !== null && "ch-version-in text-refuse")}>{shown}</span>
    </span>
  );
}

function NameCard({ demo }: { demo: Demo }) {
  const s = demo.nameState;
  const label = demo.ownerLabel(s?.owner);
  const changed = label === "You";
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 15_000);
    return () => clearInterval(id);
  }, []);
  return (
    <section className={cx("rounded-md border bg-paper transition-colors duration-300", changed ? "border-refuse/40" : "border-line")}>
      <header className="border-b border-line px-4 py-2.5">
        <h2 className="text-[15px] font-medium text-ink">The name</h2>
      </header>
      <div className="grid grid-cols-[1fr_auto] items-end gap-4 px-4 pb-4 pt-3">
        <div className="min-w-0">
          {s ? (
            <p className="truncate font-mono text-[17px] text-ink" title={s.name}>
              {s.name}
            </p>
          ) : (
            <Skeleton className="h-6 w-48" />
          )}
          <dl className="mt-3 space-y-1.5 text-[15px]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="w-[5.5rem] shrink-0 text-[13px] text-muted">Owner</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2">
                {s ? (
                  <>
                    <span className={cx("font-medium", changed ? "text-refuse" : "text-ink")}>{label}</span>
                    <ChainLink value={s.owner} kind="address" />
                  </>
                ) : (
                  <Skeleton className="h-5 w-32" />
                )}
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="w-[5.5rem] shrink-0 text-[13px] text-muted">Resolves to</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2">
                {s ? (
                  <>
                    <span className="font-medium text-ink">{demo.ownerLabel(s.resolvedAddress)}</span>
                    <ChainLink value={s.resolvedAddress} kind="address" />
                  </>
                ) : (
                  <Skeleton className="h-5 w-32" />
                )}
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="w-[5.5rem] shrink-0 text-[13px] text-muted">Expires</dt>
              <dd className="text-[13px] text-muted">
                {s ? <Expiry at={s.expiresAt} /> : <Skeleton className="h-4 w-20" />}
              </dd>
            </div>
          </dl>
        </div>
        <div className="text-right">
          <p className="mb-1 text-[13px] text-muted">ENSv2 version</p>
          {s ? <VersionNumeral value={s.version} /> : <Skeleton className="ml-auto h-[76px] w-14" />}
        </div>
      </div>
    </section>
  );
}

function Expiry({ at }: { at: number }) {
  const ms = toMs(at) - Date.now();
  if (ms <= 0) return <>expired, can be re-registered</>;
  const m = Math.ceil(ms / 60_000);
  return <>in {m < 60 ? `${m} min` : `${Math.round(m / 60)} h`} (demo names expire fast)</>;
}

function PinCard({ demo }: { demo: Demo }) {
  const pin = demo.nameState?.pin;
  return (
    <Panel title="What the agent remembers">
      {!demo.nameState ? (
        <Skeleton className="h-12 w-full" />
      ) : !pin ? (
        <p className="text-[15px] text-muted">Nothing yet. The first payment pins who owns the name.</p>
      ) : (
        <dl className="space-y-1.5 text-[15px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="w-20 shrink-0 text-[13px] text-muted">Owner</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-ink">{demo.ownerLabel(pin.owner)}</span>
              <ChainLink value={pin.owner} kind="address" />
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="w-20 shrink-0 text-[13px] text-muted">Version</dt>
            <dd className="font-mono text-[15px] text-ink">{pin.version}</dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="w-20 shrink-0 text-[13px] text-muted">Pinned</dt>
            <dd className="text-[13px] text-muted">{ago(pin.pinnedAt)}</dd>
          </div>
          {pin.recordTx && CLAIMS.M3.pinRecord && (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="w-20 shrink-0 text-[13px] text-muted">Record</dt>
              <dd>
                <ChainLink value={pin.recordTx} />
              </dd>
            </div>
          )}
          {pin.recordTx && CLAIMS.M3.pinRecord && (
            <p className="pt-1 text-[13px] text-muted">{CLAIMS.M3.pinRecord}</p>
          )}
          {pin.recordWriteFailed && CLAIMS.M3.revokedBody && (
            <p className="pt-1 text-[13px] text-refuse">
              The agent tried to write this pin to your name and failed: you revoked its role.
            </p>
          )}
        </dl>
      )}
    </Panel>
  );
}

function LedgerRowView({ row, label }: { row: LedgerRow; label: (a: string) => string }) {
  if (row.status === "approval") {
    return (
      <li className="ch-row-in grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 py-3">
        <span className="inline-flex items-center rounded-sm border border-ink/30 px-1.5 py-1 font-mono text-[13px] font-medium leading-none text-ink">
          APPROVED
        </span>
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-[13px]">
          <span className="text-ink">You approved {label(row.to)} once</span>
          <span aria-hidden className="text-muted">·</span>
          <ChainLink value={row.txHash} prefix="tx" />
        </p>
        <p className="col-start-2 font-mono text-[13px] text-muted">payee {short(row.to)} pinned</p>
      </li>
    );
  }
  const ok = row.status === "allowed";
  return (
    <li className={cx("ch-row-in grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 py-3")}>
      <Stamp kind={ok ? "allowed" : "rejected"} />
      <p className="flex flex-wrap items-baseline gap-x-1.5 text-[13px]">
        <span className={cx("font-mono", ok ? "text-allow" : "text-refuse")} title={row.reason}>
          {ok ? (row.reason ?? "COMPLETED") : `reverted${row.reason ? `: ${shortenInline(row.reason)}` : ""}`}
        </span>
        <span aria-hidden className="text-muted">·</span>
        {/* A rejected governed tx is mined (Etherscan says Success); the FAILED record is in its logs. */}
        <ChainLink value={row.txHash} prefix="tx" fragment={ok ? undefined : "eventlog"} />
      </p>
      <p className="col-start-2 font-mono text-[13px] text-muted">
        {row.amount} USDC to {short(row.to)}
      </p>
      {!ok && (
        <p className="col-start-2 text-[13px] text-muted">
          Mined, recorded on-chain as FAILED{row.reason ? `: ${shortenInline(row.reason)}` : ""}
        </p>
      )}
    </li>
  );
}

function Ledger({ demo }: { demo: Demo }) {
  if (!CLAIMS.M4.ledgerTitle) return null;
  const pending = demo.busy && ["pay", "payAgain", "trick", "chat", "override"].includes(demo.busy.action);
  return (
    <Panel title={CLAIMS.M4.ledgerTitle} sub={CLAIMS.M4.ledgerSub} className="border-ink/25">
      {demo.ledger.length === 0 && !pending ? (
        <p className="text-[15px] text-muted">{CLAIMS.M4.ledgerEmpty}</p>
      ) : (
        <ol className="-my-3 divide-y divide-line" aria-live="polite">
          {pending && (
            <li className="flex items-center gap-3 py-3 text-[13px] text-muted">
              <Stamp kind="pending" />
              {demo.busy?.pendingTx ? (
                <span>
                  Submitted · <ChainLink value={demo.busy.pendingTx.txHash} /> waiting for a block
                </span>
              ) : (
                <span>Waiting for the agent</span>
              )}
            </li>
          )}
          {[...demo.ledger].reverse().map((r) => (
            <LedgerRowView key={r.id} row={r} label={demo.ownerLabel} />
          ))}
        </ol>
      )}
    </Panel>
  );
}

function OwnerControls({ demo }: { demo: Demo }) {
  if (!CLAIMS.M3.revokeTitle) return null;
  const busy = demo.busy?.action === "revoke";
  const failed = demo.failure?.action === "revoke" && !demo.failure.expired;
  return (
    <Panel title={CLAIMS.M3.revokeTitle}>
      {demo.revoked ? (
        <>
          <p className="text-[15px] text-ink">{CLAIMS.M3.revokedBody}</p>
          {demo.openRefusalId && CLAIMS.M3.revokedTry && (
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => demo.openRefusalId && demo.actions.override(demo.openRefusalId, true)}
              busy={demo.busy?.action === "override"}
              disabled={!!demo.busy && demo.busy.action !== "override"}
            >
              {CLAIMS.M3.revokedTry}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="text-[15px] text-muted">{CLAIMS.M3.revokeBody}</p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={demo.actions.revoke}
            busy={busy}
            disabled={!demo.nameState?.pin || (!!demo.busy && !busy)}
          >
            {CLAIMS.M3.revokeButton}
          </Button>
          {!demo.nameState?.pin && <p className="mt-2 text-[13px] text-muted">Available after the first payment.</p>}
          {failed && <p className="mt-2 text-[13px] text-refuse">{demo.failure?.message} Try again.</p>}
        </>
      )}
    </Panel>
  );
}

export function Rail({ demo }: { demo: Demo }) {
  return (
    <div className="flex flex-col gap-3">
      <NameCard demo={demo} />
      <Ledger demo={demo} />
      <PinCard demo={demo} />
      <OwnerControls demo={demo} />
    </div>
  );
}
