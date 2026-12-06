"use client";
// Live mainnet receipt for mute.eth, from GET /api/mute. Nothing on-chain is hard-coded:
// owners, amounts, dates and hashes all come from the API; on error the panel offers
// Etherscan and the ENS app instead of stale numbers.
import { useCallback, useEffect, useState } from "react";
import type { MutePanel } from "@/components/demo/types";
import { ChainLink, Stamp, short, toMs } from "@/components/demo/ui";
import { MAINNET } from "@/components/demo/copy";

type Load = { s: "loading" } | { s: "error" } | { s: "ok"; data: MutePanel; mock: boolean };

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 1000 ? 0 : 2 });
const day = (t: number) =>
  new Date(toMs(t)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const monthOf = (t: number) => new Date(toMs(t)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

// The MOCK DATA badge follows the API: it shows only while the response carries x-demo-mock: 1.
export function MuteReceipt() {
  const [load, setLoad] = useState<Load>({ s: "loading" });

  const fetchIt = useCallback(async () => {
    setLoad({ s: "loading" });
    try {
      const r = await fetch("/api/mute", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const data = (await r.json()) as MutePanel;
      if (!data || !Array.isArray(data.inflows)) throw new Error("shape");
      setLoad({ s: "ok", data, mock: r.headers.get("x-demo-mock") === "1" });
    } catch {
      setLoad({ s: "error" });
    }
  }, []);

  useEffect(() => {
    void fetchIt();
  }, [fetchIt]);

  return (
    <div className="ui ui-receipt lp-receipt" aria-live="polite" aria-busy={load.s === "loading"}>
      <div className="lp-receipt__head">
        <span className="mono lp-receipt__name">mute.eth</span>
        <span className="lp-receipt__src">Ethereum mainnet, read live</span>
        {load.s === "ok" && load.mock && <span className="lp-mock">MOCK DATA</span>}
      </div>

      {load.s === "loading" && <Skeleton />}

      {load.s === "error" && (
        <div className="lp-receipt__error">
          <p>The mainnet read didn&apos;t answer. Public RPCs flake; the chain still has it.</p>
          <div className="lp-receipt__fallback">
            <button type="button" className="btn btn--secondary" onClick={() => void fetchIt()}>
              Read it again
            </button>
            <a className="link" href="https://app.ens.domains/mute.eth" target="_blank" rel="noreferrer">
              Open mute.eth in the ENS app
            </a>
          </div>
        </div>
      )}

      {load.s === "ok" && <Rows data={load.data} />}
    </div>
  );
}

function Rows({ data }: { data: MutePanel }) {
  const total = data.inflows.reduce((a, b) => a + b.amountUsd, 0);
  const months = Array.from(new Set(data.inflows.map((i) => monthOf(i.at))));
  return (
    <>
      <ul className="lp-receipt__rows">
        {data.previousOwner && (
          <li>
            <span className="lp-receipt__k">Previous owner</span>
            <span className="lp-receipt__v">
              <ChainLink value={data.previousOwner} kind="address" explorer={MAINNET} label={short(data.previousOwner)} />
            </span>
          </li>
        )}
        {data.inflows.length > 0 && (
          <li className="lp-receipt__money">
            <span className="lp-receipt__k">
              Paid to that wallet{months.length === 1 ? ` in ${months[0]}` : ""}
            </span>
            <span className="lp-receipt__total">{usd(total)} in USDC</span>
            <ul className="lp-receipt__tx">
              {data.inflows.map((i) => (
                <li key={i.txHash}>
                  <span className="mono">{usd(i.amountUsd)}</span>
                  <span className="muted">{day(i.at)}</span>
                  <ChainLink value={i.txHash} explorer={MAINNET} label="tx" />
                </li>
              ))}
            </ul>
          </li>
        )}
        {data.newOwner && (
          <li>
            <span className="lp-receipt__k">
              Re-registered{data.reRegisteredAt ? ` on ${day(data.reRegisteredAt)}` : ""} by
            </span>
            <span className="lp-receipt__v">
              <ChainLink value={data.newOwner} kind="address" explorer={MAINNET} label={short(data.newOwner)} />
              {data.reRegisteredTx && <ChainLink value={data.reRegisteredTx} explorer={MAINNET} label="tx" />}
            </span>
          </li>
        )}
      </ul>
      {data.changedHands && (
        <p className="lp-receipt__verdict">
          <Stamp kind="refused" />
          <span>Any payment sent to “mute.eth” now goes to the new owner.</span>
        </p>
      )}
    </>
  );
}

function Skeleton() {
  return (
    <ul className="lp-receipt__rows lp-skel" aria-label="Reading mute.eth from mainnet">
      {[0, 1, 2].map((i) => (
        <li key={i}>
          <span className="lp-skel__bar" style={{ width: "38%" }} />
          <span className="lp-skel__bar" style={{ width: "26%" }} />
        </li>
      ))}
    </ul>
  );
}
