import { Stamp } from "@/components/demo/ui";
import { STORY } from "./story";

// The problem above the fold, in three frames: you pay a name, the name changes hands, Soter stops
// the next payment. One picture for assistive tech (role="img" + the label); the frames are drawn UI,
// not controls. Tagged Example: alice.eth is a real name, so no addresses and no links.
export function ProblemStrip() {
  const s = STORY.strip;
  const [paid, lapsed, stopped] = s.frames;
  return (
    <div className="lp-strip" role="img" aria-label={s.label}>
      <span className="lp-example lp-strip__tag" aria-hidden="true">
        Example
      </span>
      <ol className="lp-strip__frames" aria-hidden="true">
        <li className="lp-strip__frame">
          <span className="lp-strip__n">1</span>
          <p className="lp-strip__say">{paid.say}</p>
          <p className="lp-strip__ui">
            <span className="mono">{paid.left}</span>
            <span className="lp-strip__arrow">→</span>
            <span className="lp-strip__ok">{paid.right}</span>
          </p>
        </li>
        <li className="lp-strip__frame">
          <span className="lp-strip__n">2</span>
          <p className="lp-strip__say">{lapsed.say}</p>
          <p className="lp-strip__ui">
            <span className="mono">{lapsed.left}</span>
            <span className="lp-strip__arrow">→</span>
            <span className="lp-strip__bad">{lapsed.right}</span>
          </p>
        </li>
        <li className="lp-strip__frame lp-strip__frame--stop">
          <span className="lp-strip__n">3</span>
          <p className="lp-strip__say">{stopped.say}</p>
          <p className="lp-strip__ui">
            <span className="mono">{stopped.left}</span>
            <span className="lp-strip__arrow">→</span>
            <Stamp kind="refused" />
            <span>{stopped.right}</span>
          </p>
        </li>
      </ol>
    </div>
  );
}
