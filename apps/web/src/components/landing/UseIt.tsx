import { CLAIMS } from "./claims";
import { GITHUB_HREF } from "./Nav";
import { STORY } from "./story";

// "Use it today": the ways in that are live now, in plain words. Each one is gated by
// CLAIMS.INTEGRATIONS; the section hides until at least one of the first three is live.
export function UseIt() {
  const i = CLAIMS.INTEGRATIONS;
  const u = STORY.useIt;
  if (!i.page.live && !i.api.live && !i.mcp.live) return null;
  return (
    <section className="section" id="use" aria-labelledby="use-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="use-h">{u.title}</h2>
          <p>{u.lede}</p>
        </div>
        <ul className="grid lp-use">
          {i.page.live && (
            <li className="card span-3 lp-use__card">
              <h3>{u.page.title}</h3>
              <p>{u.page.body}</p>
              <a className="link lp-use__mono" href={i.page.example}>
                {i.page.example}
              </a>
            </li>
          )}
          {i.api.live && (
            <li className="card span-3 lp-use__card">
              <h3>{u.api.title}</h3>
              <p>{u.api.body}</p>
              <pre className="lp-use__code">
                <code>{`curl "${i.api.url}"`}</code>
              </pre>
            </li>
          )}
          {i.mcp.live && (
            <li className="card span-3 lp-use__card">
              <h3>{u.mcp.title}</h3>
              <p>{u.mcp.body}</p>
              <pre className="lp-use__code">
                <code>{i.mcp.url}</code>
              </pre>
              <ol className="lp-use__steps">
                {u.mcp.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </li>
          )}
          {i.sdk.live && (
            <li className="card span-3 lp-use__card">
              <h3>{u.sdk.title}</h3>
              <p>{u.sdk.body}</p>
              <pre className="lp-use__code">
                <code>{u.sdk.code}</code>
              </pre>
              <a className="link" href={`${GITHUB_HREF}#readme`} target="_blank" rel="noreferrer">
                {u.sdk.link}
              </a>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}
