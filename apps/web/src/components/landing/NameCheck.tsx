"use client";
// "Check any .eth name": the live mainnet history check, GET /api/check?name= (STEERING Pass 2.2).
// The verdict, owners and tx come from the API; nothing is filled in here. While the API answers
// with the x-demo-mock header, a "sample data" tag shows; it disappears when the real backend is on.
import { useState, type FormEvent } from "react";
import type { MainnetVerdict } from "@/lib/api/types";
import { ChainLink, short, toMs } from "@/components/demo/ui";
import { MAINNET } from "@/components/demo/copy";

type Load =
  | { s: "idle" }
  | { s: "loading"; name: string }
  | { s: "error"; name: string; msg: string }
  | { s: "ok"; data: MainnetVerdict; mock: boolean };

// Pass 2.2 / -77: one name that changed hands, one that didn't, so the check visibly doesn't flag everything.
const EXAMPLES = ["rate.eth", "vitalik.eth"];

const day = (t: number) =>
  new Date(toMs(t)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function tidy(raw: string): string {
  const n = raw.trim().toLowerCase();
  return n && !n.includes(".") ? `${n}.eth` : n;
}

export function NameCheck() {
  const [value, setValue] = useState("");
  const [load, setLoad] = useState<Load>({ s: "idle" });

  async function check(raw: string) {
    const name = tidy(raw);
    if (!name) return;
    setValue(name);
    setLoad({ s: "loading", name });
    try {
      const r = await fetch(`/api/check?name=${encodeURIComponent(name)}`, { cache: "no-store" });
      const body = (await r.json().catch(() => null)) as (MainnetVerdict & { error?: string }) | null;
      if (!r.ok || !body || typeof body.changedHands !== "boolean") {
        const msg =
          r.status >= 400 && r.status < 500 && body?.error
            ? body.error
            : "The mainnet read didn't answer. Public RPCs flake; try it again.";
        setLoad({ s: "error", name, msg });
        return;
      }
      setLoad({ s: "ok", data: body, mock: r.headers.get("x-demo-mock") === "1" });
    } catch {
      setLoad({ s: "error", name, msg: "The mainnet read didn't answer. Public RPCs flake; try it again." });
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
        {load.s === "error" && <p className="lp-check__error">{load.msg}</p>}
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
    </div>
  );
}
