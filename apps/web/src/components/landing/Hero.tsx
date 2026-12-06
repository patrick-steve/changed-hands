import { CLAIMS } from "./claims";
import { Arrow, CTA, DEMO_HREF } from "./Nav";
import { ProblemStrip } from "./ProblemStrip";
import { STORY, TITLE } from "./story";

export function Hero() {
  return (
    <section className="hero hero--centred" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text">
          <div className="hero__c">
            <p className="pill">
              <span>{STORY.hero.pill}</span>
            </p>
            <h1 id="hero-h">{TITLE}</h1>
            <p className="hero__lead">{STORY.hero.lede}</p>
            <div className="btn-row">
              <a className="btn btn--primary" href={DEMO_HREF}>
                {CTA}
                <Arrow />
              </a>
              <a className="btn btn--secondary" href="#how">
                {STORY.hero.secondary}
              </a>
            </div>
            <p className="lp-hero-note">
              {CLAIMS.DEMO_SEPOLIA.live ? "Real Sepolia transactions · " : ""}No wallet needed · About 60 seconds
              {CLAIMS.VIDEO.url && (
                <>
                  {" · "}
                  <a className="link" href="#video">
                    Watch the 3-minute demo
                  </a>
                </>
              )}
            </p>
          </div>

          <div className="hero__window">
            <div className="ly-piece lp-win">
              <ProblemStrip />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
