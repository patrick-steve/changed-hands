// Small presentation primitives shared by the demo (and the landing hero via RefusalCard).
// Tokens: apps/web/src/app/globals.css, spec: apps/web/DESIGN.md.
"use client";

import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { onMockChange } from "./api";
import type { Hex } from "./types";
import { SEPOLIA } from "./copy";

export function short(addr: string, head = 6, tail = 4): string {
  if (!addr || addr.length <= head + tail + 1) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

/** API timestamps may be seconds or milliseconds; normalise to ms. */
export function toMs(t: number): number {
  return t < 1e12 ? t * 1000 : t;
}

export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - toMs(t)) / 1000));
  if (s < 60) return `${s} second${s === 1 ? "" : "s"} ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Shorten any full address inside a contract string, e.g. "NotPinned(0xB0b…1234)". */
export function shortenInline(text: string): string {
  return text.replace(/0x[0-9a-fA-F]{40}/g, (a) => short(a));
}

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export type StampKind = "allowed" | "refused" | "rejected" | "warn" | "pending";

const STAMP: Record<StampKind, { word: string; cls: string }> = {
  allowed: { word: "ALLOWED", cls: "text-allow bg-allow-tint border-allow" },
  refused: { word: "REFUSED", cls: "text-refuse bg-refuse-tint border-refuse" },
  rejected: { word: "REJECTED", cls: "text-refuse bg-refuse-tint border-refuse" },
  warn: { word: "WARN", cls: "text-warn bg-warn-tint border-warn" },
  pending: { word: "PENDING", cls: "text-warn bg-warn-tint border-warn" },
};

/** Verdict stamp: the one all-caps exception in the system (DESIGN.md). */
export function Stamp({ kind, size = "sm" }: { kind: StampKind; size?: "sm" | "lg" }) {
  const s = STAMP[kind];
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-sm border font-mono font-medium leading-none",
        size === "lg" ? "px-2.5 py-1.5 text-[15px]" : "px-1.5 py-1 text-[13px]",
        s.cls,
      )}
    >
      {s.word}
    </span>
  );
}

/** Mono hash or address, linked to Etherscan, middle-truncated. */
export function ChainLink({
  value,
  kind = "tx",
  explorer = SEPOLIA,
  label,
  prefix,
  fragment,
  className,
}: {
  value: Hex | string;
  kind?: "tx" | "address";
  explorer?: string;
  label?: ReactNode;
  /** Words before the short hash, e.g. "payment tx": the hash itself always shows. */
  prefix?: string;
  /** Explorer page section, e.g. "eventlog" for a governed tx whose failure is in its logs. */
  fragment?: string;
  className?: string;
}) {
  const [mock, setMock] = useState(false);
  useEffect(() => onMockChange((m) => setMock(m === "server")), []);
  // Mock hashes don't exist on Sepolia: a link would open "not found" and read as fake proof.
  // While the API serves mock data, show the hash as plain text. Mainnet links are real, so they stay.
  if (mock && explorer === SEPOLIA) {
    return (
      <span className={cx("font-mono text-[13px] text-ink", className)} title={value}>
        {prefix && <span className="font-sans text-muted">{prefix} </span>}
        {label ?? short(value)}
      </span>
    );
  }
  return (
    <a
      href={`${explorer}/${kind}/${value}${fragment ? `#${fragment}` : ""}`}
      target="_blank"
      rel="noreferrer"
      className={cx(
        "font-mono text-[13px] text-ink underline decoration-line-strong underline-offset-[3px] transition-colors duration-200 hover:decoration-ink",
        className,
      )}
      title={value}
    >
      {prefix && <span className="font-sans text-muted">{prefix} </span>}
      {label ?? short(value)}
      <span aria-hidden className="ml-0.5 text-muted">↗</span>
      <span className="sr-only"> (opens Etherscan)</span>
    </a>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
  busy?: boolean;
  full?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "primary", busy, full, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        "relative inline-flex min-h-11 items-center justify-center gap-2 rounded-sm px-4 text-[16px] font-medium leading-tight",
        "transition-[background-color,border-color,color,transform] duration-150 ease-out-quart active:translate-y-px",
        "disabled:cursor-not-allowed disabled:active:translate-y-0",
        variant === "primary" &&
          "bg-accent text-accent-ink hover:bg-[color-mix(in_oklab,var(--ch-accent),black_14%)] disabled:bg-[color-mix(in_oklab,var(--ch-accent),var(--ch-paper)_45%)]",
        variant === "secondary" &&
          "border border-ink/80 bg-transparent text-ink hover:bg-ink/[0.05] disabled:border-line-strong disabled:text-muted",
        variant === "ghost" && "text-ink underline-offset-4 hover:underline disabled:text-muted",
        full && "w-full",
        className,
      )}
    >
      {busy && <Dots />}
      {children}
    </button>
  );
});

export function Dots({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cx("ch-dots inline-flex gap-[3px]", className)}>
      <i />
      <i />
      <i />
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx("ch-skeleton block rounded-sm", className)} />;
}

/** Friendly failure with a manual retry. POSTs never retry on their own. */
export function RetryNote({
  title,
  detail,
  onRetry,
  retryLabel = "Try again",
  extra,
}: {
  title: string;
  detail?: string;
  onRetry?: () => void;
  retryLabel?: string;
  extra?: ReactNode;
}) {
  return (
    <div role="alert" className="rounded-md border border-warn/40 bg-warn-tint px-4 py-3">
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {detail && <p className="mt-0.5 text-[13px] text-muted">{detail}</p>}
      {(onRetry || extra) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          {onRetry && (
            <Button variant="secondary" onClick={onRetry} className="min-h-10 px-3 text-[15px]">
              {retryLabel}
            </Button>
          )}
          {extra}
        </div>
      )}
    </div>
  );
}
