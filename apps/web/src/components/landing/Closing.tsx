import { CLAIMS } from "./claims";
import { Arrow, CTA, DEMO_HREF, GITHUB_HREF } from "./Nav";

const COLS: { head: string; links: { href: string; label: string; external?: boolean }[] }[] = [
  {
    head: "Product",
    links: [
      { href: "#how", label: "How it works" },
      { href: "#ensv2", label: "Why ENSv2" },
      { href: "#governed", label: CLAIMS.M4.live ? "Governed account" : "Can't be talked round" },
    ],
  },
  {
    head: "Try it",
    links: [
      { href: DEMO_HREF, label: "Live demo" },
      { href: GITHUB_HREF, label: "Source on GitHub", external: true },
    ],
  },
  {
    head: "Sources",
    links: [
      { href: "https://doi.org/10.1145/3646547.3689009", label: "IMC 2024", external: true },
      { href: "https://github.com/ensdomains/contracts-v2/issues/489", label: "ensdomains/contracts-v2 #489", external: true },
    ],
  },
];

export function Closing() {
  return (
    <footer className="footer closing footer--statement" id="contact" aria-labelledby="close-h">
      <div className="wrap">
        <div className="closing__cta close--type">
          <div className="section-head">
            <h2 id="close-h">Try to steal a name.</h2>
            <p>Take a demo name from its owner, then ask the agent to pay it. No wallet needed.</p>
          </div>
          <a className="btn btn--primary btn--xl btn--wide" href={DEMO_HREF}>
            {CTA}
            <Arrow />
          </a>
        </div>
        <div className="closing__links">
          <div className="grid">
            <div className="span-4 stack-4">
              <a className="nav__logo" href="#top">
                Changed Hands
              </a>
              <p className="footer__lede">
                A payment guard for AI agents that pay ENS names. Built at ETHGlobal Agentic Markets for the ENS and
                Bloxchain tracks.
              </p>
            </div>
            {COLS.map((c, i) => (
              <div className={`span-2 footer__col${i === 0 ? " start-7" : ""}`} key={c.head}>
                <h3>{c.head}</h3>
                <ul>
                  {c.links.map((l) => (
                    <li key={l.href}>
                      <a href={l.href} {...(l.external ? { target: "_blank", rel: "noreferrer" } : {})}>
                        {l.label}
                      </a>
                    </li>
                  ))}
                  {c.head === "Sources" && <li className="muted">EuroSec 2026</li>}
                </ul>
              </div>
            ))}
          </div>
          <div className="footer__legal">
            <span>© 2026 Changed Hands</span>
            <span className="muted">ETHGlobal Agentic Markets, December 2026</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
