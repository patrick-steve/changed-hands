"use client";
// "Check any .eth name": the live mainnet history check, GET /api/check?name= (STEERING Pass 2.2).
// The verdict, owners and tx come from the API; nothing is filled in here. While the API answers
// with the x-demo-mock header, a "sample data" tag shows; it disappears when the real backend is on.
import { useRef, useState, type FormEvent } from "react";
import type { MainnetVerdict } from "@/lib/api/types";
import { ChainLink, short, toMs } from "@/components/demo/ui";
import { MAINNET } from "@/components/demo/copy";

type Load =
  | { s: "idle" }
  | { s: "loading"; name: string }
  | { s: "error"; name: string; msg: string; retry: boolean }
  | { s: "ok"; data: MainnetVerdict; mock: boolean };

// Pass 2.2 / -77: one name that changed hands, one that didn't, so the check visibly doesn't flag everything.
const EXAMPLES = ["rate.eth", "vitalik.eth"];

const day = (t: number) =>
  new Date(toMs(t)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// Every failure reads as a sentence (STEERING Pass 3 queue item 4); the API's raw text never shows.
const TIMEOUT_MS = 8000;
const LOOKS_LIKE_ETH = /^[^\s/]+\.eth$/;
const SLOW = "Mainnet took too long to answer. Try again in a moment.";
const BUSY = "Mainnet is busy right now. Try again in a moment.";
const notEth = (name: string) => `“${name}” doesn't look like a .eth name. Try one like rate.eth.`;
const unregistered = (name: string) => `${name} has never been registered, so there's no owner to change hands.`;

function tidy(raw: string): string {
  const n = raw.trim().toLowerCase();
  return n && !n.includes(".") ? `${n}.eth` : n;
}

export function NameCheck() {
  const [value, setValue] = useState("");
  const [load, setLoad] = useState<Load>({ s: "idle" });
  // Only the latest check may write the result (chips can be tapped quickly).
  const latest = useRef(0);

  async function check(raw: string) {
    const name = tidy(raw);
    if (!name) return;
    setValue(name);
    const id = ++latest.current;
    const done = (next: Load) => {
      if (id === latest.current) setLoad(next);
    };
    if (!LOOKS_LIKE_ETH.test(name)) {
      done({ s: "error", name, msg: notEth(name), retry: false });
      return;
    }
    setLoad({ s: "loading", name });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(`/api/check?name=${encodeURIComponent(name)}`, { cache: "no-store", signal: ctrl.signal });
      const body = (await r.json().catch(() => null)) as MainnetVerdict | null;
      if (r.status === 400) return done({ s: "error", name, msg: notEth(name), retry: false });
      if (r.status === 404) return done({ s: "error", name, msg: unregistered(name), retry: false });
      if (!r.ok || !body || typeof body.changedHands !== "boolean") {
        return done({ s: "error", name, msg: BUSY, retry: true });
      }
      done({ s: "ok", data: body, mock: r.headers.get("x-demo-mock") === "1" });
    } catch {
      done({ s: "error", name, msg: ctrl.signal.aborted ? SLOW : BUSY, retry: true });
    } finally {
      clearTimeout(timer);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void check(value);
  }

  const busy = load.s === "loading";

  return (
    <div className="lp-check">
      <form className="lp-check__form" onSubmit={onSubmit} role="search" aria-label="Check any .eth name">
        <label className="lp-check__label" htmlFor="lp-check-name">
          Check any .eth name
        </label>
        <div className="lp-check__row">
          <input
            id="lp-check-name"
            className="lp-check__input mono"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="rate.eth"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Reading" : "Check"}
          </button>
        </div>
        <div className="lp-check__examples">
          <span className="muted">Try</span>
          {EXAMPLES.map((n) => (
            <button key={n} type="button" className="lp-chip mono" onClick={() => void check(n)} disabled={busy}>
              {n}
            </button>
          ))}
        </div>
      </form>

      <div className="lp-check__result" aria-live="polite" aria-busy={busy}>
        {load.s === "loading" && <p className="muted">Reading {load.name} from mainnet…</p>}
        {load.s === "error" && (
          <p className={load.retry ? "lp-check__error" : "lp-check__note"}>
            {load.msg}
            {load.retry && (
              <>
                {" "}
                <button type="button" className="link lp-check__retry" onClick={() => void check(load.name)}>
                  Check again
                </button>
              </>
            )}
          </p>
        )}
        {load.s === "ok" && <Result data={load.data} mock={load.mock} />}
      </div>
    </div>
  );
}

function Result({ data, mock }: { data: MainnetVerdict; mock: boolean }) {
  return (
    <div className="lp-check__verdict">
      <p className="lp-check__head">
        <span className={`lp-verdict ${data.changedHands ? "lp-verdict--changed" : "lp-verdict--same"}`}>
          {data.changedHands ? "CHANGED HANDS" : "NOT CHANGED HANDS"}
        </span>
        <span className="mono">{data.name}</span>
        {mock && <span className="lp-mock">sample data</span>}
      </p>
      {data.changedHands ? (
        <p className="lp-check__line">
          {data.previousOwner && (
            <>
              From <ChainLink value={data.previousOwner} kind="address" explorer={MAINNET} label={short(data.previousOwner)} />{" "}
            </>
          )}
          {data.newOwner && (
            <>
              to <ChainLink value={data.newOwner} kind="address" explorer={MAINNET} label={short(data.newOwner)} />
            </>
          )}
          {data.reRegisteredAt ? `, re-registered on ${day(data.reRegisteredAt)}` : ""}
          {data.reRegisteredTx && (
            <>
              {" "}
              <ChainLink value={data.reRegisteredTx} explorer={MAINNET} label="tx" />
            </>
          )}
        </p>
      ) : (
        <p className="lp-check__line">No re-registration by someone new on record. An agent paying it pays the same owner.</p>
      )}
      {!mock && (
        <p className="lp-check__line">
          <a className="lp-check__retry" href={`/check/${encodeURIComponent(data.name)}`}>
            Share this result
          </a>
        </p>
      )}
    </div>
  );
}
