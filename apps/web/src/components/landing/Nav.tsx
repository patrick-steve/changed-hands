import { CLAIMS } from "./claims";

export const DEMO_HREF = "/demo";
export const GITHUB_HREF = "https://github.com/patrick-steve/changed-hands";
export const CTA = "Try to steal a name";

export function Arrow() {
  return (
    <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
      <path className="m-arrow__stem" d="M1 6h8" />
      <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  );
}

const LINKS = [
  { href: "#proof", label: "Proof" },
  { href: "#how", label: "Steps" },
  { href: "#ensv2", label: "ENSv2" },
  { href: "#governed", label: CLAIMS.M4.live ? "Bloxchain" : "Safety" },
];

export function Nav() {
  return (
    <header className="nav nav--centre">
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">
          Skip to content
        </a>
        <a className="nav__logo" href="#top">
          Changed Hands
        </a>
        <nav className="nav__links" aria-label="Main">
          {LINKS.map((l) => (
            <div className="nav__item" key={l.href}>
              <a className="nav__link" href={l.href}>
                {l.label}
              </a>
            </div>
          ))}
          <div className="nav__item">
            <a className="nav__link" href={GITHUB_HREF} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        </nav>
        <div className="nav__actions">
          <a className="btn btn--primary" href={DEMO_HREF}>
            {CTA}
          </a>
        </div>
        <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}

// Phone only (system.css): fixed at the foot once the hero's button has scrolled away.
export function ActionBar() {
  return (
    <nav className="actionbar" aria-label="Quick actions">
      <a className="btn btn--primary" href={DEMO_HREF}>
        {CTA}
      </a>
    </nav>
  );
}
