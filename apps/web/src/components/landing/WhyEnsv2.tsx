import { CLAIMS } from "./claims";
import { STORY } from "./story";

const ROWS = [
  { pin: "the address", wrong: "Breaks every time the owner rotates wallets." },
  { pin: "the token ID", wrong: "Changes on every ENSv2 role grant: constant false alarms." },
  {
    pin: "the ENSv2 version",
    wrong: "Changes only when the name is re-registered. This is what we pin.",
    ours: true,
  },
];

export function WhyEnsv2() {
  return (
    <section
      className="section mo-lc"
      id="builders"
      data-moment="line-carries-colour"
      aria-labelledby="builders-h"
    >
      <div className="wrap">
        <div className="section-head lp-head-wide">
          <h2 id="builders-h" className="lp-builders__h">{STORY.builders.title}</h2>
          <h3 id="ensv2" className="t-h2">
            A raw address can&apos;t tell you it changed hands. <span className="muted">An ENSv2 name can.</span>
          </h3>
        </div>
        <div className="grid lp-split">
          <div className="span-6 lp-ensv2__text">
            <table className="lp-table">
              <thead>
                <tr>
                  <th scope="col">If you pin</th>
                  <th scope="col">What happens</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.pin} className={r.ours ? "is-ours" : undefined}>
                    <th scope="row">{r.pin}</th>
                    <td>{r.wrong}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="lp-ensv2__note">
              Resolving to the same address isn&apos;t proof. After a takeover a name can keep pointing at the old
              address until the new owner changes it. Soter checks who owns the name, not just where it points.
              {CLAIMS.M3.live && ` ${CLAIMS.M3.parentCheck}`}
            </p>
            {CLAIMS.M3.live && (
              <p className="lp-ensv2__note">
                {CLAIMS.M3.delegationBefore}
                <code className="lp-code">{CLAIMS.M3.pinsRecord}</code>
                {CLAIMS.M3.delegationAfter}
              </p>
            )}
            <p className="lp-ensv2__foot">
              Names still arriving from ENSv1 have no counter yet. For those, Soter reads their v1 history: did
              the old registration expire, and is the new owner someone else?
            </p>
          </div>
          <div className="span-6 start-7">
            <div
              className="lp-ticket"
              role="img"
              aria-label="The ENSv2 version of alice.eth ticks from 0 to 1 when the name is re-registered."
            >
              <div className="lp-ticket__head">
                <span className="mono">alice.eth</span>
                <span>ENSv2 version</span>
              </div>
              {/* drawn as one picture: the numerals are the signature, not a heading */}
              <svg className="lp-ticket__nums" viewBox="0 0 440 200" aria-hidden="true">
                <text className="lp-ticket__old" x="96" y="168" textAnchor="middle">0</text>
                <line className="lp-ticket__strike" x1="40" y1="104" x2="152" y2="104" />
                <text className="lp-ticket__arrow" x="212" y="122" textAnchor="middle">→</text>
                <text className="lp-ticket__new" x="336" y="176" textAnchor="middle">1</text>
              </svg>
              <div className="lp-ticket__foot" aria-hidden="true">
                <span>re-registered</span>
                <span className="mono">new owner, new version</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
