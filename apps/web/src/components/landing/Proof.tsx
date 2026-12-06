import { CLAIMS } from "./claims";
import { MuteReceipt } from "./MuteReceipt";
import { NameCheck } from "./NameCheck";

// Research figures are static text with their source line (steering rule 6); everything
// on-chain in this section is read live by MuteReceipt.
const FIGURES = [
  { label: "Expired .eth names re-registered per day", value: "about 75" },
  { label: "Share of all new .eth registrations that are expired names", value: "60%" },
  { label: "Went to someone new, where the previous owner is on record", value: "96%" },
];

export function Proof({ mock }: { mock: boolean }) {
  return (
    <section className="section ground-surface" id="proof" aria-labelledby="proof-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="proof-h">On 5 December 2026, mute.eth changed hands.</h2>
          <p>
            Its previous owner&apos;s wallet was still being paid in USDC after the name expired. Now the name
            resolves to whoever re-registered it.
          </p>
        </div>
        <div className="grid lp-split">
          <div className="span-6 lp-proof__text">
            <ul className="rows lp-figures">
              {FIGURES.map((f) => (
                <li key={f.label}>
                  <span className="rows__name">{f.label}</span>
                  <span className="rows__value lp-figures__v">{f.value}</span>
                </li>
              ))}
            </ul>
            <p className="lp-source">ENSv2 mainnet registrations, 27 Oct to 5 Dec 2026.</p>
            <p className="lp-footnote">
              We can&apos;t see whether those payers used the name. We can see that the name now pays someone else.
            </p>
            {CLAIMS.CHECK.live && <NameCheck />}
          </div>
          <div className="span-6 start-7">
            <MuteReceipt mock={mock} />
          </div>
        </div>
      </div>
    </section>
  );
}
