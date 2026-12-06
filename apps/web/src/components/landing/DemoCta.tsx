import { Arrow, CTA, DEMO_HREF } from "./Nav";
import { STORY } from "./story";
import { Tested } from "./Tested";

// The one main action, after the live proof and before the technical block.
export function DemoCta() {
  const d = STORY.demo;
  return (
    <section className="section ground-brand lp-demo-cta" id="demo" aria-labelledby="demo-h">
      <div className="wrap">
        <div className="section-head lp-demo-cta__head">
          <h2 id="demo-h">{d.title}</h2>
          <p>{d.line}</p>
          <div className="btn-row">
            <a className="btn btn--primary btn--xl" href={DEMO_HREF}>
              {CTA}
              <Arrow />
            </a>
          </div>
        </div>
        <Tested />
      </div>
    </section>
  );
}
