// Shareable check page: /check/rate.eth. Server-rendered from the same mainnet read as
// GET /api/check, so a pasted link previews with the verdict. Styled with the landing kit.
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { KitHead, KitScripts } from "@/components/landing/KitHead";
import { CTA, DEMO_HREF } from "@/components/landing/Nav";
import "@/components/landing/landing.css";
import "./check.css";
import { lookupErrorMessage, lookupVerdict, verdictDay, verdictSentence } from "@/lib/api/lookup";
import type { MainnetVerdict } from "@/lib/api/types";

export const dynamic = "force-dynamic";

const ETHERSCAN = "https://etherscan.io";

type Outcome = { ok: true; verdict: MainnetVerdict } | { ok: false; message: string };

function decode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

const shortHex = (v: string) => `${v.slice(0, 6)}…${v.slice(-4)}`;

// One mainnet read per request, shared by generateMetadata and the page. Never throws.
const check = cache(async (raw: string): Promise<Outcome> => {
  const name = decode(raw).trim().toLowerCase().slice(0, 64);
  try {
    return { ok: true, verdict: await lookupVerdict(name) };
  } catch (err) {
    return { ok: false, message: lookupErrorMessage(err, name || "that name") };
  }
});

type Props = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await params;
  const shown = decode(name).trim().toLowerCase().slice(0, 64);
  const out = await check(name);
  const title = out.ok
    ? `${out.verdict.name}: ${out.verdict.changedHands ? "changed hands" : "not re-registered"} · Soter`
    : `Check ${shown} · Soter`;
  const description = out.ok ? verdictSentence(out.verdict) : out.message;
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Soter", type: "website" },
    twitter: { card: "summary_large_image", title, description },
    ...(out.ok ? {} : { robots: { index: false } }),
  };
}

function Addr({ value }: { value: string }) {
  return (
    <a className="mono" href={`${ETHERSCAN}/address/${value}`} target="_blank" rel="noreferrer" title={value}>
      {shortHex(value)}
    </a>
  );
}

function Verdict({ v }: { v: MainnetVerdict }) {
  return (
    <div className="lp-check__verdict">
      <p className="lp-check__head">
        <span className={`lp-verdict ${v.changedHands ? "lp-verdict--changed" : "lp-verdict--same"}`}>
          {v.changedHands ? "CHANGED HANDS" : "NOT CHANGED HANDS"}
        </span>
        <span className="mono">{v.name}</span>
      </p>
      {v.changedHands ? (
        <dl className="lp-check__line ck-facts">
          {v.previousOwner && (
            <div>
              <dt className="muted">Previous owner</dt>
              <dd>
                <Addr value={v.previousOwner} />
              </dd>
            </div>
          )}
          {v.newOwner && (
            <div>
              <dt className="muted">New owner</dt>
              <dd>
                <Addr value={v.newOwner} />
              </dd>
            </div>
          )}
          {v.reRegisteredAt !== undefined && (
            <div>
              <dt className="muted">Re-registered</dt>
              <dd>
                {verdictDay(v.reRegisteredAt)}
                {v.reRegisteredTx && (
                  <>
                    {" "}
                    <a className="mono" href={`${ETHERSCAN}/tx/${v.reRegisteredTx}`} target="_blank" rel="noreferrer">
                      view tx {shortHex(v.reRegisteredTx)}
                    </a>
                  </>
                )}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="lp-check__line">No re-registration by someone new on record.</p>
      )}
    </div>
  );
}

export default async function CheckPage({ params }: Props) {
  const { name } = await params;
  const out = await check(name);
  return (
    <>
      <KitHead />
      <header className="nav nav--centre">
        <div className="wrap nav__bar">
          <Link className="nav__logo" href="/">
            Soter
          </Link>
          <div className="nav__actions">
            <a className="btn btn--primary" href={DEMO_HREF}>
              {CTA}
            </a>
          </div>
        </div>
      </header>
      <main id="top">
        <section className="section ground-surface" aria-labelledby="check-h">
          <div className="wrap">
            <div className="section-head">
              <h1 id="check-h">{out.ok ? verdictSentence(out.verdict) : out.message}</h1>
              <p>Soter checks who owns an ENS name before your AI agent pays it, and asks you if it changed hands.</p>
            </div>
            {out.ok && (
              <div className="lp-check">
                <Verdict v={out.verdict} />
              </div>
            )}
            <p className="btn-row ck-actions">
              <Link className="btn btn--primary" href="/#try">
                Check another name
              </Link>
              <a className="btn btn--secondary" href={DEMO_HREF}>
                See the live demo
              </a>
            </p>
          </div>
        </section>
      </main>
      <KitScripts />
    </>
  );
}
