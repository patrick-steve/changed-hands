import { Stamp } from "@/components/demo/ui";
import { CLAIMS, publishLine, publishTitle, stepsHeading } from "./claims";

type Step = {
  title: string;
  body: string;
  primitive?: string;
  panel: React.ReactNode;
};

const STEPS: Step[] = [
  {
    title: "Pin the owner",
    body: "The first time your agent pays a name, it records the owner and the name's ENSv2 version.",
    primitive: "eacVersionId",
    panel: (
      <dl className="lp-frag">
        <div><dt>pin</dt><dd>alice.eth</dd></div>
        <div><dt>owner</dt><dd>0xA11c…A11c</dd></div>
        <div><dt>version</dt><dd className="lp-frag__big">0</dd></div>
      </dl>
    ),
  },
  {
    title: "Check every payment",
    body: "Before every later payment, it checks the name's owner and version again.",
    primitive: "registry owner + eacVersionId",
    panel: (
      <dl className="lp-frag">
        <div><dt>read</dt><dd>alice.eth</dd></div>
        <div><dt>pinned</dt><dd>version 0</dd></div>
        <div><dt>now</dt><dd className="lp-frag__big lp-frag__changed">1</dd></div>
      </dl>
    ),
  },
  {
    title: "Refuse and ask you",
    body: "If the name was re-registered, the payment stops and you're asked.",
    primitive: CLAIMS.M4.live ? CLAIMS.M4.refusePrimitive : undefined,
    panel: (
      <div className="lp-frag lp-frag--ask">
        <Stamp kind="refused" size="lg" />
        <p>alice.eth changed hands. Pay the new owner?</p>
        <p className="lp-frag__btns"><span>Pay new owner</span><span>Cancel</span></p>
      </div>
    ),
  },
  {
    title: publishTitle(),
    body: publishLine(),
    primitive: CLAIMS.N2.live ? CLAIMS.N2.exampleName : CLAIMS.N2.fallbackPrimitive,
    panel: (
      <dl className="lp-frag">
        <div><dt>lookup</dt><dd>rate.eth</dd></div>
        <div><dt>verdict</dt><dd>changed hands</dd></div>
        <div><dt>in</dt><dd>tx 0x…</dd></div>
      </dl>
    ),
  },
];

export function HowItWorks() {
  return (
    <section className="section" id="how" aria-labelledby="how-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="how-h">{stepsHeading()}</h2>
        </div>
        <ol className="grid lp-steps">
          {STEPS.map((s, i) => (
            <li className="card card--row span-3 lp-step" key={s.title}>
              <span className="lp-step__n mono">{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              {s.primitive && <code className="lp-step__prim">{s.primitive}</code>}
              <div className="panel lp-step__panel">{s.panel}</div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
