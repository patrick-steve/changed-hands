import { MuteReceipt } from "./MuteReceipt";
import { STORY } from "./story";

// Why it matters: sourced figures as static text with their source line (steering rule 6);
// the mute.eth case beside them is read live by MuteReceipt.
export function Proof() {
  const w = STORY.why;
  return (
    <section className="section ground-surface" id="proof" aria-labelledby="proof-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="proof-h">{w.title}</h2>
          <p>{w.lede}</p>
        </div>
        <div className="grid lp-split">
          <div className="span-6 lp-proof__text">
            <ul className="rows lp-figures">
              {w.figures.map((f) => (
                <li key={f.label}>
                  <span className="rows__name">{f.label}</span>
                  <span className="rows__value lp-figures__v">{f.value}</span>
                </li>
              ))}
            </ul>
            <p className="lp-source">{w.source}</p>
          </div>
          <div className="span-6 start-7 lp-proof__case">
            <p className="lp-eyebrow">{w.receiptEyebrow}</p>
            <MuteReceipt />
          </div>
        </div>
      </div>
    </section>
  );
}
