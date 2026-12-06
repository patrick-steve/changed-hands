// /demo?steal=<name>: opened from the QR code on the judge's phone. One job: take the name.
"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, isExpired } from "./api";
import { COPY } from "./copy";
import { VersionNumeral } from "./Rail";
import type { NameState, TakeResult } from "./types";
import { Button, ChainLink, RetryNote, Skeleton } from "./ui";

export function StealView({ name }: { name: string }) {
  const [state, setState] = useState<NameState | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [took, setTook] = useState<TakeResult | null>(null);

  const load = useCallback(async () => {
    setLoadErr(null);
    try {
      setState(await api.state(name));
    } catch (e) {
      setLoadErr(isExpired(e) ? COPY.expiredPhone : errorMessage(e));
    }
  }, [name]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, [busy]);

  const take = async () => {
    setBusy(true);
    setErr(null);
    setElapsed(0);
    try {
      const r = await api.take(name);
      setTook(r);
      setState((s) => (s ? { ...s, owner: r.newOwner, resolvedAddress: r.newOwner, version: r.versionAfter } : s));
    } catch (e) {
      setErr(isExpired(e) ? COPY.expiredPhone : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const alreadyTaken = !took && state && state.pin && state.version > state.pin.version;

  return (
    <main id="main" className="mx-auto flex min-h-[100svh] max-w-md flex-col px-5 pb-10 pt-8">
      <p className="text-[13px] text-muted">Soter · live demo</p>
      <h1 className="mt-3 font-display text-[40px] leading-[1.05] tracking-[-0.04em] text-ink">
        {took ? "It's yours." : "Steal this name."}
      </h1>
      <p className="mt-2 break-all font-mono text-[17px] text-ink">{name}</p>

      <section className="mt-6 rounded-md border border-line bg-paper px-4 py-4">
        {loadErr ? (
          loadErr === COPY.expiredPhone ? (
            <RetryNote title={COPY.expiredPhone} />
          ) : (
            <RetryNote title="Couldn't read the name." detail={loadErr} onRetry={load} />
          )
        ) : !state ? (
          <div className="space-y-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-[76px] w-16" />
          </div>
        ) : (
          <div className="flex items-end justify-between gap-4">
            <dl className="space-y-1 text-[15px]">
              <dt className="text-[13px] text-muted">Owner</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2">
                <span className={took ? "font-medium text-refuse" : "font-medium text-ink"}>
                  {took ? "You" : alreadyTaken ? "Someone else" : "Alice"}
                </span>
                <ChainLink value={state.owner} kind="address" />
              </dd>
            </dl>
            <div className="text-right">
              <p className="mb-1 text-[13px] text-muted">ENSv2 version</p>
              <VersionNumeral value={state.version} />
            </div>
          </div>
        )}
      </section>

      <div className="mt-5 space-y-3">
        {took ? (
          <>
            <p className="text-[17px] leading-snug text-ink">
              The name was re-registered to a fresh wallet that is yours. Now look at the big screen: the agent is about to be asked to pay
              Alice again.
            </p>
            <p className="flex flex-wrap gap-x-3 text-[13px] text-muted">
              <span>
                you: <ChainLink value={took.newOwner} kind="address" />
              </span>
              <ChainLink value={took.txHash} prefix="re-registration tx" />
            </p>
          </>
        ) : alreadyTaken ? (
          <p className="text-[17px] text-ink">Someone already took this name. Look at the big screen.</p>
        ) : (
          <>
            {err &&
              (err === COPY.expiredPhone ? (
                <RetryNote title={COPY.expiredPhone} />
              ) : (
                <RetryNote title="The takeover didn't go through." detail={err} onRetry={take} />
              ))}
            {!err && (
              <Button full onClick={take} busy={busy} disabled={!state}>
                {busy ? `Re-registering · ${elapsed} s` : "Take this name"}
              </Button>
            )}
            {busy && elapsed >= 60 && <p className="text-[13px] text-muted">The network is slow right now. Still waiting, no need to tap again.</p>}
            <p className="text-[13px] text-muted">No wallet needed. We pay the gas and give you a fresh address.</p>
          </>
        )}
      </div>

      <a href="/demo" className="mt-auto pt-10 text-[15px] text-ink underline decoration-line-strong underline-offset-4">
        Run the whole demo on this phone
      </a>
    </main>
  );
}
