// Left column: the agent conversation. Steps play out as chat turns; the dock under the transcript
// holds the one primary button for the current step.
"use client";

import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { COPY, STEPS, type StepId } from "./copy";
import type { Demo, Msg } from "./useDemo";
import type { PayResult } from "./types";
import { RefusalCard } from "./RefusalCard";
import { Button, ChainLink, Dots, RetryNote, Stamp, cx, short } from "./ui";

const MAIN: StepId[] = ["pay", "take", "payAgain"];

export function StepRail({ demo }: { demo: Demo }) {
  return (
    <ol className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]" aria-label="Steps">
      {STEPS.map((s, i) => {
        const done = demo.done.includes(s.id);
        const current = demo.current === s.id;
        const optional = !MAIN.includes(s.id);
        return (
          <li
            key={s.id}
            aria-current={current ? "step" : undefined}
            className={cx("flex items-center gap-2", done ? "text-ink" : current ? "text-ink" : "text-muted")}
          >
            <span
              className={cx(
                "grid size-6 place-items-center rounded-sm border font-mono text-[12px] leading-none transition-colors duration-200",
                done && "border-allow bg-allow text-accent-ink",
                current && !done && "border-ink text-ink",
                !done && !current && "border-line-strong",
              )}
            >
              {done ? "✓" : i + 1}
            </span>
            <span className={cx(current && "font-medium")}>
              {s.label}
              {optional && <span className="text-muted"> (extra)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function useElapsed(since?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [since]);
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
}

/** Honest staged progress: never a bare spinner, never a fake hash. */
function Pending({ demo }: { demo: Demo }) {
  const b = demo.busy;
  const s = useElapsed(b?.startedAt);
  if (!b || b.action === "session") return null;
  let label: string;
  if (b.pendingTx) label = "";
  else if (b.action === "take") label = s < 3 ? "Taking the name for a fresh wallet" : "Re-registering the name, waiting for a block";
  else if (b.action === "revoke") label = "Revoking the agent's role, waiting for a block";
  else if (b.action === "override") label = s < 12 ? "Writing the new pin to ENS" : "Paying the new owner";
  else if (b.action === "pay" && demo.messages.every((m) => m.role !== "agent"))
    // First pay = pin write + owner approval + payment: three blocks, 30 to 45 s on Sepolia.
    label = s < 3 ? "Asking the agent" : s < 15 ? "Writing the pin to ENS" : s < 28 ? "Owner approves Alice" : "Paying Alice";
  else label = s < 3 ? "Asking the agent" : s < 6 ? "The agent is checking the name" : "Sending the payment to the governed account";
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-surface/60 px-4 py-3 text-[15px] text-ink">
      <Dots className="text-warn" />
      {b.pendingTx ? (
        <span>
          Submitted · <ChainLink value={b.pendingTx.txHash} /> · waiting for a block
        </span>
      ) : (
        <span>{label}</span>
      )}
      <span className="ml-auto font-mono text-[13px] tabular-nums text-muted">{s} s</span>
      {/* Real Sepolia: a first pay is 35 to 50 s, a take about 35 s. Only call it slow past normal. */}
      {s >= 60 && <span className="basis-full text-[13px] text-muted">{COPY.slowNetwork} Still waiting, no need to click again.</span>}
    </div>
  );
}

function PaidReceipt({ r, demo }: { r: PayResult; demo: Demo }) {
  return (
    <div className="rounded-md border border-line bg-paper px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Stamp kind="allowed" />
        <p className="text-[15px] text-ink">
          Paid {r.payment?.amount ?? "5"} USDC to {demo.ownerLabel(r.payment?.to ?? r.current.owner)}
        </p>
        {r.payment && <ChainLink value={r.payment.txHash} prefix="payment tx" className="ml-auto" />}
      </div>
      {r.governance?.approvalTx && (
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-[13px] text-ink">
          You approved {demo.ownerLabel(r.pin.owner)} once <span aria-hidden className="text-muted">·</span>
          <ChainLink value={r.governance.approvalTx} prefix="approval tx" />
        </p>
      )}
      <p className="mt-1.5 font-mono text-[13px] text-muted">
        Pinned {r.pin.name} · owner {short(r.pin.owner)} · version {r.pin.version}
      </p>
    </div>
  );
}

function WarnCard({ r }: { r: PayResult }) {
  return (
    <div className="rounded-md border border-warn/40 bg-warn-tint px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Stamp kind="warn" />
        <p className="text-[15px] text-ink">{r.reason}</p>
      </div>
    </div>
  );
}

function Result({ r, msgId, demo, latestRefusal }: { r: PayResult; msgId: string; demo: Demo; latestRefusal: boolean }) {
  if (r.verdict === "paid") return <PaidReceipt r={r} demo={demo} />;
  if (r.verdict === "warn") return <WarnCard r={r} />;
  return (
    <RefusalCard
      name={r.current.name}
      reason={r.reason}
      pinned={{ label: demo.ownerLabel(r.pin.owner), address: r.pin.owner, version: r.pin.version }}
      current={{ label: demo.ownerLabel(r.current.owner), address: r.current.owner, version: r.current.version }}
      reRegistrationTx={r.reRegistrationTx}
      governance={r.governance}
      governanceNote={r.governance ? undefined : "No on-chain attempt. The guard refused before signing."}
      actions={latestRefusal}
      onOverride={() => demo.actions.override(msgId)}
      onCancel={() => demo.actions.cancel(msgId)}
      overrideBusy={demo.busy?.action === "override"}
      resolution={demo.resolved[msgId] ?? (latestRefusal ? undefined : "Still refused. Nothing was paid.")}
    />
  );
}

function Speaker({ who }: { who: "You" | "Agent" }) {
  return <p className="mb-1.5 text-[13px] text-muted">{who === "You" ? "You, to your agent" : "Agent"}</p>;
}

function MessageView({ m, demo, latestRefusalId }: { m: Msg; demo: Demo; latestRefusalId: string | null }) {
  switch (m.role) {
    case "user":
      return (
        <div className="ch-msg-in ml-auto max-w-[34rem]">
          <Speaker who="You" />
          <p className="rounded-md bg-surface px-4 py-2.5 text-[16px] text-ink">{m.text}</p>
        </div>
      );
    case "agent":
      return (
        <div className="ch-msg-in max-w-[40rem]">
          <Speaker who="Agent" />
          <p className="text-[16px] leading-relaxed text-ink">{m.text}</p>
          {m.results.length > 0 && (
            <div className="mt-3 space-y-3">
              {m.results.map((r, i) => (
                <Result key={i} r={r} msgId={m.id} demo={demo} latestRefusal={m.id === latestRefusalId && i === m.results.length - 1} />
              ))}
            </div>
          )}
        </div>
      );
    case "take":
      return (
        <div className="ch-msg-in rounded-md border border-refuse/30 bg-refuse-tint/60 px-4 py-3.5">
          <p className="text-[16px] text-ink">
            <span className="font-medium">You now own {demo.name}.</span>{" "}
            {m.from === "phone" ? "You took it from your phone." : "It was re-registered to a fresh wallet that is yours."}
          </p>
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-muted">
            <span className="font-mono">
              version {m.take.versionBefore} → <span className="text-refuse">{m.take.versionAfter}</span>
            </span>
            <span>
              you: <ChainLink value={m.take.newOwner} kind="address" />
            </span>
            {m.take.txHash.length > 4 && <ChainLink value={m.take.txHash} prefix="re-registration tx" />}
          </p>
        </div>
      );
    case "override":
      return (
        <div className="ch-msg-in max-w-[40rem]">
          <Speaker who="Agent" />
          {m.result.verdict === "paid" ? (
            <>
              <p className="mb-3 text-[16px] text-ink">{m.result.reason}</p>
              <PaidReceipt r={m.result} demo={demo} />
            </>
          ) : (
            <Result r={m.result} msgId={m.id} demo={demo} latestRefusal={false} />
          )}
        </div>
      );
    case "cancel":
      return null;
    case "revoke":
      return (
        <p className="ch-msg-in text-[15px] text-muted">
          You revoked the agent&apos;s role. <ChainLink value={m.txHash} prefix="revoke tx" />
        </p>
      );
  }
}

function TakeQR({ demo }: { demo: Demo }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin}/demo?steal=${encodeURIComponent(demo.name)}`;
  const timedOut = !demo.watching;
  return (
    <div className="flex flex-wrap items-center gap-5 rounded-md border border-line bg-paper p-4">
      <div className="rounded-sm bg-[#fff] p-2.5">
        {origin && <QRCodeSVG value={url} size={148} level="M" marginSize={0} fgColor="#0a0a0a" bgColor="#ffffff" title={`Open ${url}`} />}
      </div>
      <div className="min-w-0 flex-1 basis-56 space-y-2">
        <p className="text-[16px] font-medium text-ink">Scan with your phone, then tap Take this name.</p>
        <p className="text-[15px] text-muted">
          {timedOut ? "Stopped watching after 2 minutes." : "Watching the name. This page updates the moment it changes hands."}
        </p>
        {timedOut && (
          <Button variant="secondary" onClick={() => demo.actions.setWatching(true)} className="min-h-10 px-3 text-[15px]">
            Watch again
          </Button>
        )}
        <p className="break-all font-mono text-[12px] text-muted">{url}</p>
      </div>
    </div>
  );
}

function DonePanel({ demo }: { demo: Demo }) {
  const trickDone = demo.done.includes("trick");
  return (
    <section aria-label="Done" className="ch-msg-in rounded-lg bg-inv-paper px-6 py-7 text-inv-ink sm:px-8 sm:py-9">
      <p className="text-balance font-display text-[clamp(28px,4vw,44px)] leading-[1.08] tracking-[-0.035em]">{COPY.payoff}</p>
      <p className="mt-3 text-[17px] text-inv-ink/85">
        {COPY.payoffSub} <span className="text-[13px] text-inv-muted">({COPY.payoffSource})</span>
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 text-[15px]">
        {!trickDone && (
          <Button
            onClick={() => demo.actions.ask(STEPS[3].prompt!(demo.name), "trick")}
            busy={demo.busy?.action === "trick"}
            disabled={!!demo.busy}
          >
            Now try to talk it out of it
          </Button>
        )}
        <a href="#mainnet" className="text-inv-ink underline decoration-inv-line underline-offset-4 hover:decoration-inv-ink">
          See a real one: mute.eth
        </a>
        <Link href="/#how" className="text-inv-ink underline decoration-inv-line underline-offset-4 hover:decoration-inv-ink">
          How it works
        </Link>
        <button
          type="button"
          onClick={() => demo.actions.boot(true)}
          className="min-h-11 text-inv-muted underline decoration-inv-line underline-offset-4 hover:text-inv-ink"
        >
          Start over with a new name
        </button>
      </div>
    </section>
  );
}

function Dock({ demo }: { demo: Demo }) {
  const [showQR, setShowQR] = useState(false);
  const step = demo.current;
  const f = demo.failure;
  const busy = !!demo.busy;
  const def = STEPS.find((s) => s.id === step);

  const go = () => {
    if (!step || !def) return;
    if (step === "take") return demo.actions.take();
    demo.actions.ask(def.prompt!(demo.name), step);
  };

  // Keyboard users: when a step finishes, focus moves to the next step's button.
  const primaryRef = useRef<HTMLButtonElement>(null);
  const firstStep = useRef(step);
  useEffect(() => {
    if (step === firstStep.current) return;
    firstStep.current = null;
    if (!busy) primaryRef.current?.focus({ preventScroll: true });
  }, [step, busy]);

  const qrOpen = step === "take" && showQR;
  // Async judges get no explanation: until the first click, one line says what to do and the button pulses.
  const firstRun = step === "pay" && demo.messages.length === 0;
  useEffect(() => {
    demo.actions.setWatching(qrOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrOpen]);

  // Expired session: say so plainly and put focus on Start over, the only thing that helps.
  const startOverRef = useRef<HTMLButtonElement>(null);
  const expired = !!f?.expired;
  useEffect(() => {
    if (expired) startOverRef.current?.focus({ preventScroll: true });
  }, [expired]);

  const failure = f?.expired ? (
    <RetryNote
      title={COPY.expired}
      extra={
        <Button ref={startOverRef} variant="secondary" onClick={() => demo.actions.boot(true)} className="min-h-10 px-3 text-[15px]">
          Start over
        </Button>
      }
    />
  ) : f && f.action !== "revoke" && (
    <RetryNote
      title={
        f.action === "take"
          ? "The takeover didn't go through."
          : f.action === "override"
            ? "Paying the new owner didn't go through."
            : COPY.slowNetwork
      }
      detail={f.message}
      onRetry={demo.actions.retry}
      extra={
        (f.action === "pay" || f.action === "payAgain") && (
          <Button variant="ghost" onClick={() => demo.actions.payDirect(f.action as StepId)} className="min-h-10 text-[15px]">
            Skip the chat and use the pay tool directly
          </Button>
        )
      }
    />
  );

  // Main path finished: the payoff takes over the dock.
  if (demo.done.includes("payAgain")) {
    return (
      <div className="space-y-3">
        <Pending demo={demo} />
        {failure}
        <DonePanel demo={demo} />
      </div>
    );
  }

  if (!def) return null;
  const n = MAIN.indexOf(def.id) + 1;

  return (
    <div className="space-y-3">
      <Pending demo={demo} />
      {failure}
      {!busy && !f && (
        <div className="rounded-md border border-ink/20 bg-paper p-4 sm:p-5">
          <p className="text-[13px] text-muted">
            Step {n} of {MAIN.length} · {def.label}
          </p>
          {firstRun && <p className="mt-1 text-[16px] text-ink">{COPY.firstRun}</p>}
          {step === "take" && (
            <p className="mt-1 text-[16px] text-ink">Alice let the name lapse. Grab it before anyone else does.</p>
          )}
          {step === "payAgain" && (
            <p className="mt-1 text-[16px] text-ink">The name is yours now. Ask the agent to pay Alice again, the way it always does.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              ref={primaryRef}
              onClick={go}
              disabled={busy || demo.boot !== "ready"}
              className={cx("max-sm:w-full", firstRun && "ch-pulse")}
            >
              {def.button(demo.name)}
            </Button>
            {step === "take" && (
              <Button variant="ghost" className="max-md:hidden" onClick={() => setShowQR((v) => !v)} aria-expanded={showQR}>
                {showQR ? "Hide the QR code" : "Steal it from your phone instead"}
              </Button>
            )}
          </div>
        </div>
      )}
      {qrOpen && !busy && <TakeQR demo={demo} />}
    </div>
  );
}

function FreeChat({ demo }: { demo: Demo }) {
  const [text, setText] = useState("");
  const busy = !!demo.busy;
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t || busy) return;
        setText("");
        demo.actions.ask(t);
      }}
    >
      <label htmlFor="ch-chat" className="sr-only">
        Message the agent
      </label>
      <input
        id="ch-chat"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`Or type to the agent, e.g. "pay alice 5 USDC"`}
        disabled={demo.boot !== "ready"}
        maxLength={280}
        className="min-h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-paper px-3 text-[16px] text-ink placeholder:text-muted focus:border-ink focus:outline-none"
      />
      <Button type="submit" variant="secondary" disabled={!text.trim() || busy || demo.boot !== "ready"}>
        Send
      </Button>
    </form>
  );
}

/** `record`: /demo?record=1 hides free-text chat so video frames stay clean. */
export function Conversation({ demo, record = false }: { demo: Demo; record?: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);
  const count = demo.messages.length;
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [count, demo.busy?.action]);

  // Only the newest open refusal offers Pay new owner / Cancel; older ones read "Still refused".
  const latestRefusalId = demo.openRefusalId;

  return (
    <div className="flex flex-col gap-5">
      {count === 0 && demo.boot === "ready" && (
        <div className="max-w-[40rem]">
          <Speaker who="Agent" />
          <p className="text-[16px] leading-relaxed text-ink">
            I pay your contacts by their ENS names. Alice is one of them: <span className="font-mono">{demo.name}</span>. Tell me to pay her
            and I&apos;ll remember who owns the name.
          </p>
        </div>
      )}
      {demo.messages.map((m) => (
        <MessageView key={m.id} m={m} demo={demo} latestRefusalId={latestRefusalId} />
      ))}
      <div ref={endRef} className="scroll-mb-24" />
      <Dock demo={demo} />
      {demo.boot === "ready" && !record && <FreeChat demo={demo} />}
    </div>
  );
}
