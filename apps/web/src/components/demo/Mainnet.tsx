// Below the loop: the real thing on mainnet. Live mute.eth panel and "Check any name".
"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, api, errorMessage } from "./api";
import { MAINNET } from "./copy";
import type { MainnetVerdict, MutePanel } from "./types";
import { Button, ChainLink, RetryNote, Skeleton, Stamp, cx } from "./ui";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const day = (t: number) =>
  new Date(t < 1e12 ? t * 1000 : t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Mute() {
  const [data, setData] = useState<MutePanel | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try {
      setData(await api.mute());
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <RetryNote title="Couldn't load mute.eth from mainnet right now." detail={err} onRetry={load} />;
  if (!data)
    return (
      <div className="space-y-3">
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  const total = data.inflows.reduce((a, b) => a + b.amountUsd, 0);
  return (
    <div className="min-w-0">
      <h3 className="font-display text-[26px] leading-tight tracking-[-0.03em] text-ink">
        {data.reRegisteredAt ? `On ${day(data.reRegisteredAt)}, ${data.name} changed hands.` : `${data.name} changed hands.`}
      </h3>
      <dl className="mt-4 divide-y divide-line border-y border-line text-[15px]">
        {data.previousOwner && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
            <dt className="text-[13px] text-muted">Old owner</dt>
            <dd>
              <ChainLink value={data.previousOwner} kind="address" explorer={MAINNET} />
              {data.inflows.length > 0 && (
                <span className="mt-1 block text-ink">
                  received <span className="font-medium">{usd(total)} in USDC</span> in{" "}
                  {data.inflows.map((f, i) => (
                    <span key={f.txHash}>
                      {i > 0 && ", "}
                      <ChainLink value={f.txHash} explorer={MAINNET} prefix={day(f.at)} />
                    </span>
                  ))}
                </span>
              )}
            </dd>
          </div>
        )}
        {data.newOwner && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
            <dt className="text-[13px] text-muted">Re-registered by</dt>
            <dd className="flex flex-wrap items-baseline gap-x-3">
              <ChainLink value={data.newOwner} kind="address" explorer={MAINNET} />
              {data.reRegisteredTx && <ChainLink value={data.reRegisteredTx} explorer={MAINNET} prefix="re-registration tx" />}
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-4 text-[16px] text-ink">Any payment sent to &ldquo;{data.name}&rdquo; now goes to the new owner.</p>
      <p className="mt-2 text-[13px] text-muted">
        We can&apos;t see whether those payers used the name. We can see that the name now pays someone else.
      </p>
    </div>
  );
}

function Check() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<MainnetVerdict | null>(null);
  const [err, setErr] = useState<string | null>(null);
  /** 400 / 404: the name itself is the problem (invalid, never registered). Retrying won't help. */
  const [notice, setNotice] = useState<string | null>(null);
  const run = async (name: string) => {
    const n = name.trim().toLowerCase();
    if (!n) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    setRes(null);
    try {
      setRes(await api.check(n.endsWith(".eth") ? n : `${n}.eth`));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 400 || e.status === 404)) setNotice(e.message);
      else setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-w-0">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(q);
        }}
      >
        <label htmlFor="ch-check" className="sr-only">
          Any mainnet ENS name
        </label>
        <input
          id="ch-check"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="any .eth name, e.g. mute.eth"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-paper px-3 font-mono text-[16px] text-ink placeholder:font-sans placeholder:text-muted focus:border-ink focus:outline-none"
        />
        <Button type="submit" busy={busy} disabled={!q.trim()}>
          Check
        </Button>
      </form>
      <div className="mt-3 min-h-14" aria-live="polite">
        {err && <RetryNote title="Mainnet didn't answer." detail={err} onRetry={() => run(q)} />}
        {notice && <p className="rounded-md border border-line bg-paper px-4 py-3 text-[15px] text-ink">{notice}</p>}
        {res && (
          <div className={cx("rounded-md border px-4 py-3", res.changedHands ? "border-refuse/35 bg-refuse-tint" : "border-line bg-paper")}>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-ink">
              <Stamp kind={res.changedHands ? "refused" : "allowed"} />
              <span className="font-mono">{res.name}</span>
              <span>{res.changedHands ? "changed hands." : "has not changed hands since it was registered."}</span>
            </p>
            {!res.changedHands && res.newOwner && (
              <p className="mt-2 text-[13px] text-muted">
                owner <ChainLink value={res.newOwner} kind="address" explorer={MAINNET} />
              </p>
            )}
            {res.changedHands && (
              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted">
                {res.previousOwner && (
                  <span>
                    was <ChainLink value={res.previousOwner} kind="address" explorer={MAINNET} />
                  </span>
                )}
                {res.newOwner && (
                  <span>
                    now <ChainLink value={res.newOwner} kind="address" explorer={MAINNET} />
                  </span>
                )}
                {res.reRegisteredAt && <span>re-registered {day(res.reRegisteredAt)}</span>}
                {res.reRegisteredTx && <ChainLink value={res.reRegisteredTx} explorer={MAINNET} prefix="tx" />}
              </p>
            )}
          </div>
        )}
        {!res && !err && !notice && !busy && (
          <p className="text-[13px] text-muted">
            Try{" "}
            <button type="button" className="inline-flex min-h-11 items-center font-mono text-ink underline decoration-line-strong underline-offset-4" onClick={() => { setQ("mute.eth"); void run("mute.eth"); }}>
              mute.eth
            </button>
            , or a name you pay.
          </p>
        )}
      </div>
    </div>
  );
}

export function Mainnet() {
  return (
    <section id="mainnet" aria-labelledby="mainnet-h" className="scroll-mt-6 border-t border-line pt-10">
      <h2 id="mainnet-h" className="font-display text-[clamp(26px,3vw,34px)] leading-tight tracking-[-0.035em] text-ink">
        This already happens on mainnet.
      </h2>
      <p className="mt-2 max-w-[60ch] text-[16px] text-muted">The same question, asked of real .eth names: did it change hands? Read live from Ethereum.</p>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:gap-14">
        <Mute />
        <div className="min-w-0">
          <h3 className="text-[17px] font-medium text-ink">Check any name</h3>
          <p className="mb-3 mt-1 text-[15px] text-muted">Did it change hands since someone last paid it?</p>
          <Check />
        </div>
      </div>
    </section>
  );
}
