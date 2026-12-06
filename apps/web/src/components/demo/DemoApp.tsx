// The /demo page: "Steal Alice's name." A wallet-free loop judges run themselves.
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { onMockChange, type MockMode } from "./api";
import { CLAIMS, COPY } from "./copy";
import { Conversation, StepRail } from "./Conversation";
import { Mainnet } from "./Mainnet";
import { Rail } from "./Rail";
import { StealView } from "./StealView";
import { useDemo, type Demo } from "./useDemo";
import { Button, RetryNote, Skeleton, cx } from "./ui";

function MockBadge() {
  const [mode, setMode] = useState<MockMode>("off");
  useEffect(() => onMockChange(setMode), []);
  if (mode === "off") return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-sm border border-warn bg-warn-tint px-2 py-1 font-mono text-[12px] font-medium text-warn"
      title="The API is serving mock data: hashes are not real."
    >
      MOCK DATA
    </span>
  );
}

/** Mobile-only: the version and owner stay in view while scrolling the conversation. */
function MobileStatus({ demo }: { demo: Demo }) {
  const s = demo.nameState;
  if (!s) return null;
  const you = demo.ownerLabel(s.owner) === "You";
  return (
    <div className="sticky top-0 z-10 -mx-5 flex items-center justify-between gap-3 border-b border-line bg-paper/95 px-5 py-2 backdrop-blur-sm lg:hidden">
      <span className="min-w-0 truncate font-mono text-[13px] text-ink">{s.name}</span>
      <span className="flex shrink-0 items-baseline gap-2 text-[13px]">
        <span className={cx("font-medium", you ? "text-refuse" : "text-ink")}>{you ? "You" : "Alice"}</span>
        <span className="text-muted">version</span>
        <span className={cx("font-mono text-[17px] font-medium", you ? "text-refuse" : "text-ink")}>{s.version}</span>
      </span>
    </div>
  );
}

/** Session creation can take 20 to 30 s on the real backend: say so, and count. */
function BootWait() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  return (
    <p className="pt-2 text-[13px] text-muted" role="status">
      Creating a fresh demo name for you. This can take up to a minute.{" "}
      <span className="font-mono tabular-nums">{s} s</span>
    </p>
  );
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const url = `${window.location.origin}/demo`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this link", url);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Button variant="ghost" className="min-h-11 px-2 text-[13px] text-muted hover:text-ink" onClick={copy}>
      <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
    </Button>
  );
}

function Loop({ record }: { record: boolean }) {
  const demo = useDemo();
  return (
    <main id="main" data-record={record || undefined} className="mx-auto w-full max-w-[1240px] px-5 pb-20 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 py-5">
        <Link href="/" className="text-[15px] font-medium text-ink">
          Soter
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <MockBadge />
          <span className="text-[13px] text-muted">{CLAIMS.SEPOLIA.header || COPY.headerOff}</span>
          {!record && <CopyLink />}
          {demo.boot === "ready" && (
            <Button
              variant="ghost"
              className="min-h-11 px-2 text-[13px] text-muted hover:text-ink"
              onClick={() => demo.actions.boot(true)}
            >
              Start over
            </Button>
          )}
        </div>
      </header>

      <section className="pb-8 pt-6 sm:pt-10">
        <h1 className="font-display text-[clamp(40px,6vw,72px)] font-normal leading-[1.02] tracking-[-0.045em] text-ink">{COPY.h1}</h1>
        <p className="mt-4 max-w-[58ch] text-[17px] leading-relaxed text-muted sm:text-[18px]">
          {COPY.sub}
          {CLAIMS.SEPOLIA.subTail && ` ${CLAIMS.SEPOLIA.subTail}`}
        </p>
      </section>

      <MobileStatus demo={demo} />

      {demo.boot === "error" ? (
        <div className="max-w-xl py-6">
          <RetryNote
            title="Couldn't start your demo name."
            detail={`${demo.bootError ?? ""} The network or the server may be busy.`}
            onRetry={() => demo.actions.boot()}
          />
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
          <div className="min-w-0">
            <div className="mb-6 border-b border-line pb-4">
              <StepRail demo={demo} />
            </div>
            {demo.boot === "loading" ? (
              <div className="space-y-3" aria-label="Creating your demo name">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-6 w-full max-w-[34rem]" />
                <Skeleton className="h-6 w-2/3 max-w-[28rem]" />
                <BootWait />
              </div>
            ) : (
              <Conversation demo={demo} record={record} />
            )}
          </div>
          <aside aria-label="Live state" className="lg:sticky lg:top-6 lg:self-start">
            <Rail demo={demo} />
          </aside>
        </div>
      )}

      <div className="mt-16">
        <Mainnet />
      </div>

      <footer className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-[13px] text-muted">
        <span>Soter · ETHGlobal Agentic Markets · ENS · Bloxchain</span>
        <a
          href="https://github.com/patrick-steve/soter"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center text-muted underline decoration-line-strong underline-offset-4 hover:text-ink"
        >
          Source on GitHub<span aria-hidden className="ml-0.5">↗</span>
        </a>
      </footer>
    </main>
  );
}

export function DemoApp({ steal, record = false }: { steal?: string; record?: boolean }) {
  if (steal) return <StealView name={steal} />;
  return <Loop record={record} />;
}
