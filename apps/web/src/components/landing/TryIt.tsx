import { CLAIMS } from "./claims";
import { NameCheck } from "./NameCheck";
import { STORY } from "./story";

// Live proof: the mainnet check box (GET /api/check).
export function TryIt() {
  const t = STORY.tryIt;
  return (
    <section className="section ground-surface" id="try" aria-labelledby="try-h">
      <div className="wrap">
        <div className="grid lp-split lp-try">
          <div className="span-6 section-head lp-try__head">
            <h2 id="try-h">{t.title}</h2>
            <p>{t.lede}</p>
            <p>{t.example}</p>
          </div>
          <div className="span-6 start-7">{CLAIMS.CHECK.live && <NameCheck />}</div>
        </div>
      </div>
    </section>
  );
}
