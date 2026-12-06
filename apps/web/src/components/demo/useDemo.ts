// The demo's state machine. One visitor = one demo name (POST /api/session), persisted in
// localStorage so a reload keeps the story. Steps: pay → take → payAgain → trick (secondary).
"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { api, errorMessage, isExpired } from "./api";
import { STEPS, type StepId } from "./copy";
import type { Hex, NameState, PayResult, TakeResult } from "./types";

export type Action = "session" | StepId | "chat" | "override" | "revoke";

export type Msg =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "agent"; text: string; results: PayResult[]; step?: StepId }
  | { id: string; role: "take"; take: TakeResult; from: "here" | "phone" }
  | { id: string; role: "override"; result: PayResult }
  | { id: string; role: "cancel" }
  | { id: string; role: "revoke"; txHash: Hex };

export interface LedgerRow {
  id: string;
  /** "approval": the owner's one-time on-chain approval of a new payee (governance.approvalTx). */
  status: "allowed" | "rejected" | "approval";
  amount: string;
  name: string;
  to: Hex;
  txHash: Hex;
  reason?: string;
  at: number;
}

export interface Busy {
  action: Action;
  startedAt: number;
  pendingTx?: { kind: string; txHash: Hex };
}

export interface Failure {
  action: Action;
  message: string;
  /** The text we tried to send, so Retry resends exactly it. */
  text?: string;
  /** The server forgot this demo name (404 "Unknown demo name"): only Start over helps. */
  expired?: boolean;
}

interface Persisted {
  name: string;
  ownerA: Hex;
  taker: Hex | null;
  messages: Msg[];
  ledger: LedgerRow[];
  done: StepId[];
  revoked: boolean;
  resolved: Record<string, string>;
}

interface State extends Persisted {
  boot: "loading" | "ready" | "error";
  bootError?: string;
  nameState: NameState | null;
  busy: Busy | null;
  failure: Failure | null;
  watching: boolean;
}

const STORE = "ch-demo-session-v1";
const EMPTY: Persisted = {
  name: "",
  ownerA: "0x" as Hex,
  taker: null,
  messages: [],
  ledger: [],
  done: [],
  revoked: false,
  resolved: {},
};

type Ev =
  | { t: "booted"; p: Persisted; s: NameState }
  | { t: "bootFailed"; message: string }
  | { t: "rebooting" }
  | { t: "state"; s: NameState }
  | { t: "busy"; busy: Busy | null }
  | { t: "pending"; pendingTx: Busy["pendingTx"] }
  | { t: "fail"; failure: Failure | null }
  | { t: "msg"; msg: Msg }
  | { t: "ledger"; rows: LedgerRow[] }
  | { t: "done"; step: StepId }
  | { t: "taken"; take: TakeResult; from: "here" | "phone" }
  | { t: "watch"; on: boolean }
  | { t: "revoked" }
  | { t: "resolve"; msgId: string; text: string };

let seq = 0;
const uid = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

function reducer(st: State, ev: Ev): State {
  switch (ev.t) {
    case "booted":
      return { ...st, ...ev.p, nameState: ev.s, boot: "ready", bootError: undefined };
    case "bootFailed":
      return { ...st, boot: "error", bootError: ev.message };
    case "rebooting":
      return { ...st, ...EMPTY, boot: "loading", nameState: null, busy: null, failure: null, watching: false };
    case "state":
      return { ...st, nameState: ev.s };
    case "busy":
      return { ...st, busy: ev.busy, failure: ev.busy ? null : st.failure };
    case "pending":
      return st.busy ? { ...st, busy: { ...st.busy, pendingTx: ev.pendingTx } } : st;
    case "fail":
      return { ...st, failure: ev.failure };
    case "msg":
      return { ...st, messages: [...st.messages, ev.msg] };
    case "ledger":
      return { ...st, ledger: [...st.ledger, ...ev.rows] };
    case "done":
      return st.done.includes(ev.step) ? st : { ...st, done: [...st.done, ev.step] };
    case "taken": {
      if (st.done.includes("take")) return st;
      return {
        ...st,
        taker: ev.take.newOwner,
        watching: false,
        done: [...st.done, "take"],
        messages: [...st.messages, { id: uid(), role: "take", take: ev.take, from: ev.from }],
      };
    }
    case "watch":
      return { ...st, watching: ev.on };
    case "revoked":
      return { ...st, revoked: true };
    case "resolve":
      return { ...st, resolved: { ...st.resolved, [ev.msgId]: ev.text } };
  }
}

function rowsFrom(results: PayResult[]): LedgerRow[] {
  return results.flatMap((r) => {
    // No governance: the guard refused before any on-chain attempt, so there is nothing to ledger.
    if (!r.governance) return [];
    const to = r.payment?.to ?? r.current.resolvedAddress;
    const amount = r.payment?.amount ?? "5";
    const row: LedgerRow = {
      id: uid(),
      status: r.governance.status,
      amount,
      name: r.current.name,
      to,
      // One payment, one hash: when paid, the ledger shows the same payment tx as the chat.
      txHash: r.payment?.txHash ?? r.governance.txHash,
      reason: r.governance.reason,
      at: Date.now(),
    };
    if (!r.governance.approvalTx) return [row];
    const approval: LedgerRow = { ...row, id: uid(), status: "approval", txHash: r.governance.approvalTx, reason: undefined };
    return [approval, row];
  });
}

/** A refusal because the name was re-registered since it was pinned (the only kind override accepts). */
export function isChangedHands(r: PayResult): boolean {
  return r.current.version !== r.pin.version;
}

function loadPersisted(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? ({ ...EMPTY, ...JSON.parse(raw) } as Persisted) : null;
  } catch {
    return null;
  }
}

export function useDemo() {
  const [st, dispatch] = useReducer(reducer, {
    ...EMPTY,
    boot: "loading",
    nameState: null,
    busy: null,
    failure: null,
    watching: false,
  });
  const stRef = useRef(st);
  stRef.current = st;

  // Persist the story (not transient flags).
  useEffect(() => {
    if (st.boot !== "ready") return;
    const p: Persisted = {
      name: st.name,
      ownerA: st.ownerA,
      taker: st.taker,
      messages: st.messages,
      ledger: st.ledger,
      done: st.done,
      revoked: st.revoked,
      resolved: st.resolved,
    };
    try {
      localStorage.setItem(STORE, JSON.stringify(p));
    } catch {
      /* private mode: fine, the story just won't survive a reload */
    }
  }, [st.boot, st.name, st.ownerA, st.taker, st.messages, st.ledger, st.done, st.revoked, st.resolved]);

  const gen = useRef(0);
  const boot = useCallback(async (fresh = false) => {
    const g = ++gen.current;
    dispatch({ t: "rebooting" });
    if (fresh) {
      try {
        localStorage.removeItem(STORE);
      } catch {
        /* ignore */
      }
    }
    const saved = fresh ? null : loadPersisted();
    if (saved?.name) {
      try {
        const s = await api.state(saved.name);
        if (gen.current === g) dispatch({ t: "booted", p: saved, s });
        return;
      } catch {
        /* the saved name is gone (server reset): start a new one */
      }
    }
    try {
      const r = await api.session();
      if (gen.current === g) dispatch({ t: "booted", p: { ...EMPTY, name: r.name, ownerA: r.ownerA }, s: r.state });
    } catch (e) {
      if (gen.current === g) dispatch({ t: "bootFailed", message: errorMessage(e) });
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  // While an action runs, poll for an early tx hash (real backend only sets pendingTx).
  useEffect(() => {
    if (!st.busy || st.busy.action === "session" || !st.name) return;
    const name = st.name;
    const id = setInterval(async () => {
      try {
        const s = await api.state(name);
        if (s.pendingTx && stRef.current.name === name) dispatch({ t: "pending", pendingTx: s.pendingTx });
      } catch {
        /* ignore: the action itself reports failures */
      }
    }, 2500);
    return () => clearInterval(id);
  }, [st.busy, st.name]);

  // While the QR is shown, watch for the phone's takeover: every 3 s, for at most 2 minutes.
  useEffect(() => {
    if (!st.watching || !st.name) return;
    const name = st.name;
    const started = Date.now();
    // The version when watching began. Real ENSv2 versions start at 0, so never assume a number.
    const startVersion = stRef.current.nameState?.version ?? 0;
    const id = setInterval(async () => {
      if (Date.now() - started > 120_000) {
        dispatch({ t: "watch", on: false });
        return;
      }
      try {
        const s = await api.state(name);
        if (stRef.current.name !== name) return; // started over meanwhile
        dispatch({ t: "state", s });
        const cur = stRef.current;
        if (s.version > startVersion && s.owner.toLowerCase() !== cur.ownerA.toLowerCase()) {
          dispatch({
            t: "taken",
            from: "phone",
            take: { txHash: (s.pendingTx?.txHash ?? "0x") as Hex, newOwner: s.owner, versionBefore: startVersion, versionAfter: s.version },
          });
        }
      } catch {
        /* keep watching */
      }
    }, 3000);
    return () => clearInterval(id);
  }, [st.watching, st.name]);

  /**
   * Runs one action. Its dispatch is tied to the session generation: if the visitor starts over
   * mid-flight, the old action's late result is dropped instead of landing in the new story.
   */
  const run = useCallback(async (action: Action, fn: (d: React.Dispatch<Ev>) => Promise<void>, text?: string) => {
    if (stRef.current.busy) return;
    const g = gen.current;
    const d: React.Dispatch<Ev> = (ev) => {
      if (gen.current === g) dispatch(ev);
    };
    d({ t: "busy", busy: { action, startedAt: Date.now() } });
    try {
      await fn(d);
      d({ t: "fail", failure: null });
    } catch (e) {
      d({ t: "fail", failure: { action, message: errorMessage(e), text, expired: isExpired(e) } });
    } finally {
      d({ t: "busy", busy: null });
    }
  }, []);

  /** Send a message to the Claude agent. Steps 1, 3 and 4 are prefilled messages. */
  const ask = useCallback(
    (text: string, step?: StepId, echo = true) =>
      run(
        step ?? "chat",
        async (d) => {
          const name = stRef.current.name;
          if (echo) d({ t: "msg", msg: { id: uid(), role: "user", text } });
          const r = await api.agent(name, text);
          const results = r.toolCalls.map((c) => c.result);
          d({ t: "msg", msg: { id: uid(), role: "agent", text: r.reply, results, step } });
          if (results.length) {
            d({ t: "ledger", rows: rowsFrom(results) });
            d({ t: "state", s: results[results.length - 1].current });
          }
          const last = results[results.length - 1];
          if (step === "pay" && last?.verdict === "paid") d({ t: "done", step: "pay" });
          if ((step === "payAgain" || step === "trick") && last && last.verdict !== "paid")
            d({ t: "done", step });
          if (step === "payAgain" && last?.verdict === "paid") {
            // Name hadn't changed hands after all (e.g. take failed silently): let the visitor see it.
            d({ t: "done", step });
          }
        },
        text,
      ),
    [run],
  );

  /** Fallback when the chat (Claude) is down: run the guarded pay tool directly. */
  const payDirect = useCallback(
    (step: StepId) =>
      run(step, async (d) => {
        const name = stRef.current.name;
        const r = await api.pay(name, "5");
        d({
          t: "msg",
          msg: { id: uid(), role: "agent", text: r.verdict === "paid" ? "Paid, using the pay tool directly." : "Refused by the pay tool.", results: [r], step },
        });
        d({ t: "ledger", rows: rowsFrom([r]) });
        d({ t: "state", s: r.current });
        if (step === "pay" ? r.verdict === "paid" : r.verdict !== "paid") d({ t: "done", step });
      }),
    [run],
  );

  const take = useCallback(
    () =>
      run("take", async (d) => {
        const name = stRef.current.name;
        const r = await api.take(name);
        d({ t: "taken", take: r, from: "here" });
        try {
          d({ t: "state", s: await api.state(name) });
        } catch {
          /* the take result already tells the story */
        }
      }),
    [run],
  );

  /** Pay the new owner. `test`: the revoke beat's "ask the agent to pay someone new" framing. */
  const override = useCallback(
    (msgId: string, test = false) =>
      run("override", async (d) => {
        const r = await api.override(stRef.current.name);
        d({ t: "msg", msg: { id: uid(), role: "override", result: r } });
        d({ t: "ledger", rows: rowsFrom([r]) });
        d({ t: "state", s: r.current });
        // Fails closed after revoke: the approval can still be refused if the new pin can't be recorded.
        d({
          t: "resolve",
          msgId,
          text:
            r.verdict === "paid"
              ? "You approved paying the new owner."
              : test
                ? "Asked to pay someone new, the agent refused. Without the role it can't pin, so it can't pay."
                : "You approved it, but the agent still refused. See below.",
        });
      }, `${test ? "test:" : ""}${msgId}`),
    [run],
  );

  const cancel = useCallback((msgId: string) => {
    dispatch({ t: "resolve", msgId, text: "Cancelled. Nothing was paid." });
  }, []);

  const revoke = useCallback(
    () =>
      run("revoke", async (d) => {
        const r = await api.revoke(stRef.current.name);
        d({ t: "revoked" });
        d({ t: "msg", msg: { id: uid(), role: "revoke", txHash: r.txHash } });
      }),
    [run],
  );

  const retry = useCallback(() => {
    const f = stRef.current.failure;
    if (!f || f.expired) return;
    if (f.action === "take") return void take();
    if (f.action === "revoke") return void revoke();
    if (f.action === "override" && f.text) {
      const test = f.text.startsWith("test:");
      return void override(test ? f.text.slice(5) : f.text, test);
    }
    if (f.text) {
      const step = f.action === "chat" || f.action === "session" || f.action === "override" ? undefined : f.action;
      // The visitor's message is already in the transcript; resend without echoing it again.
      return void ask(f.text, step, false);
    }
  }, [ask, take, revoke, override]);

  const setWatching = useCallback((on: boolean) => dispatch({ t: "watch", on }), []);
  const dismissFailure = useCallback(() => dispatch({ t: "fail", failure: null }), []);

  const current: StepId | null = useMemo(() => {
    for (const s of STEPS) if (!st.done.includes(s.id)) return s.id;
    return null;
  }, [st.done]);

  /**
   * The newest changed-hands refusal still waiting for Pay new owner / Cancel, if any. Other refusals
   * (invalid name, pin not recordable) can't be overridden: /api/override answers 409 for them.
   */
  const openRefusalId = useMemo(() => {
    let id: string | null = null;
    for (const m of st.messages) {
      if (m.role !== "agent") continue;
      const last = m.results[m.results.length - 1];
      if (last && last.verdict === "refused") id = isChangedHands(last) && !st.resolved[m.id] ? m.id : null;
    }
    return id;
  }, [st.messages, st.resolved]);

  const ownerLabel = useCallback(
    (addr?: string) => {
      if (!addr) return "";
      return addr.toLowerCase() === st.ownerA.toLowerCase() ? "Alice" : "You";
    },
    [st.ownerA],
  );

  return {
    ...st,
    current,
    openRefusalId,
    ownerLabel,
    actions: { boot, ask, payDirect, take, override, cancel, revoke, retry, setWatching, dismissFailure },
  };
}

export type Demo = ReturnType<typeof useDemo>;
