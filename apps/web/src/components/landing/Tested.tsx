import { TESTED } from "./claims";
import { GITHUB_HREF } from "./Nav";

// "Built and tested" (-77): one quiet row closing the governed section, counts from TESTED in claims.ts.
export function Tested() {
  return (
    <div className="lp-tested">
      <h3 className="sr-only">Built and tested</h3>
      <ul className="lp-tested__rows">
        {TESTED.rows.map((r) => (
          <li key={r.what}>
            <span className="mono lp-tested__n">
              {r.count} {r.label}
            </span>
            <span className="lp-tested__what">{r.what}</span>
          </li>
        ))}
      </ul>
      <p className="lp-tested__cap">
        {TESTED.caption} Open source:{" "}
        <a className="link" href={GITHUB_HREF} target="_blank" rel="noreferrer">
          github.com/patrick-steve/soter ↗
        </a>
      </p>
    </div>
  );
}
