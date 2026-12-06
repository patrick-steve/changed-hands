import { ChainLink, Stamp } from "@/components/demo/ui";
import { SEPOLIA } from "@/components/demo/copy";
import { CLAIMS } from "./claims";
import { NoTalk } from "./NoTalk";

// Section 5 and 6 of the steering brief share one screen: the account can't overspend (left), and
// the agent can't be argued past the check (right). Without M4 only the no-talk half remains.
export function Governed() {
  const m4 = CLAIMS.M4;
  const rows = [
    { kind: "allowed" as const, to: "pinned owner", ...m4.receipts.allowed },
    { kind: "rejected" as const, to: "changed hands", ...m4.receipts.rejected },
  ];
  return (
    <section className="section" id="governed" aria-labelledby="governed-h">
      <div className="wrap">
        <div className="section-head lp-head-wide">
          {m4.live ? (
            <>
              <h2 id="governed-h">The agent never holds a blank cheque.</h2>
              <p>{m4.body}</p>
            </>
          ) : (
            <h2 id="governed-h">You can&apos;t talk it out of it.</h2>
          )}
        </div>
        <div className="grid lp-split">
          {m4.live && (
            <div className="span-6">
              <div className="ui ui-ledger lp-ledger">
                <div className="lp-ledger__head">
                  <span>Governed account</span>
                  <span className="mono muted">Bloxchain · Sepolia</span>
                </div>
                <dl className="lp-ledger__policy">
                  <div>
                    <dt>Policy</dt>
                    <dd className="mono">pay only pinned payees</dd>
                  </div>
                  <div>
                    <dt>New payee</dt>
                    <dd>You approve it once</dd>
                  </div>
                </dl>
                <ul className="lp-ledger__rows">
                  {rows.map((r) => (
                    <li key={r.kind}>
                      <Stamp kind={r.kind} />
                      <span className="lp-ledger__what">
                        5 USDC to <span className="mono">alice-7k2q.demo.eth</span>
                        <span className="muted"> · {r.to}</span>
                      </span>
                      <span className="mono lp-ledger__detail">{r.detail}</span>
                      {r.txHash ? (
                        <ChainLink value={r.txHash} explorer={SEPOLIA} label="tx" />
                      ) : (
                        <span className="lp-example">Example</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <div className={m4.live ? "span-6 start-7" : "span-6"}>
            <NoTalk heading={m4.live} />
          </div>
        </div>
      </div>
    </section>
  );
}
