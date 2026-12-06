import { RefusalCard } from "@/components/demo/RefusalCard";
import { CLAIMS } from "./claims";
import { Arrow, CTA, DEMO_HREF } from "./Nav";

// Sample props: the same card the demo shows, with stand-in parties (no tx links, so no fake hashes).
const SAMPLE = {
  name: "alice-7k2q.soter-demo.eth",
  reason: "alice-7k2q.soter-demo.eth changed hands 40 seconds ago.",
  pinned: { label: "Alice", address: "0xA11ce0000000000000000000000000000000A11c" as const, version: 0 },
  current: { label: "You", address: "0xB0b0000000000000000000000000000000000B0b" as const, version: 1 },
};

export function Hero() {
  return (
    <section className="hero hero--centred" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text">
          <div className="hero__c">
            <p className="pill">
              <span>For AI agents that pay by ENS name</span>
            </p>
            <h1 id="hero-h">Names change hands. Your agent notices.</h1>
            <p className="hero__lead">
              Every day about 75 expired ENS names are re-registered by someone new. Soter remembers who
              your agent paid, checks the name before every payment, and refuses, then asks you, if it changed
              hands.
            </p>
            <div className="btn-row">
              <a className="btn btn--primary" href={DEMO_HREF}>
                {CTA}
                <Arrow />
              </a>
              <a className="btn btn--secondary" href="#how">
                See how it works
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

          <div
            className="hero__window"
            role="img"
            aria-label="An AI agent is asked to pay alice-7k2q.soter-demo.eth the same as last time. It reads the name's ENSv2 version, sees it went from 0 to 1, and refuses the payment."
          >
            <div className="ly-piece lp-win" inert>
              <div className="lp-win__body lp-hero-chat">
                <div className="lp-hero-chat__ask">
                  <p className="lp-msg lp-msg--me">Pay alice-7k2q.soter-demo.eth 5 USDC, the same as last time.</p>
                  <p className="lp-tool">
                    <span className="muted">check</span> ENSv2 version <s>0</s> → <b>1</b>
                  </p>
                </div>
                <div className="lp-hero-chat__card">
                  <RefusalCard {...SAMPLE} linkParties={false} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
