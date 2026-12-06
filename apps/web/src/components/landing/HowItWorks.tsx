import { Stamp } from "@/components/demo/ui";
import { STORY } from "./story";

// Three steps in plain words; the technical terms live under the hood (#builders).
const PANELS: React.ReactNode[] = [
  <dl className="lp-frag" key="pin">
    <div><dt>name</dt><dd>alice.eth</dd></div>
    <div><dt>owner</dt><dd>Alice</dd></div>
  </dl>,
  <dl className="lp-frag" key="check">
    <div><dt>name</dt><dd>alice.eth</dd></div>
    <div><dt>was</dt><dd>Alice</dd></div>
    <div><dt>now</dt><dd className="lp-frag__changed">a stranger</dd></div>
  </dl>,
  <div className="lp-frag lp-frag--ask" key="ask">
    <Stamp kind="refused" size="lg" />
    <p>alice.eth changed hands. Pay the new owner?</p>
    <p className="lp-frag__btns"><span>Pay new owner</span><span>Cancel</span></p>
  </div>,
];

export function HowItWorks() {
  const h = STORY.how;
  return (
    <section className="section" id="how" aria-labelledby="how-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="how-h">{h.title}</h2>
        </div>
        <ol className="grid lp-steps">
          {h.steps.map((s, i) => (
            <li className="card card--row span-4 lp-step" key={s.title}>
              <span className="lp-step__n mono">{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              <div className="panel lp-step__panel">{PANELS[i]}</div>
            </li>
          ))}
        </ol>
        <p className="lp-more">
          <a className="link" href="#builders">
            {h.more}
          </a>
        </p>
      </div>
    </section>
  );
}
