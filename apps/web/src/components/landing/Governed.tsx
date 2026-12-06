import { ChainLink, Stamp } from "@/components/demo/ui";
import { SEPOLIA } from "@/components/demo/copy";
import { CLAIMS } from "./claims";
import { NoTalk, NoTalkChat } from "./NoTalk";
import { Tested } from "./Tested";

// Steering sections 5 and 6 share one screen: the account can't overspend (left), and the agent
// can't be argued past the check (right). Until -a9 confirms M4, only the no-talk half shows, as a
// split of its own: the heading and line on the left, the chat on the right.
export function Governed() {
  const m4 = CLAIMS.M4;
  if (!m4.live) {
    return (
      <section className="section" id="governed" aria-labelledby="governed-h">
        <div className="wrap">
          <div className="grid lp-split">
            <div className="span-6">
              <div className="section-head lp-head-tight">
                <h2 id="governed-h">You can&apos;t talk it out of it.</h2>
                <p>The check is code inside the pay tool, not an instruction the model can ignore.</p>
              </div>
            </div>
            <div className="span-6 start-7">
              <NoTalkChat />
            </div>
          </div>
          <Tested />
        </div>
      </section>
    );
  }
  const rows = [
    { kind: "allowed" as const, to: "pinned owner", ...m4.receipts.allowed },
    { kind: "rejected" as const, to: "changed hands", ...m4.receipts.rejected },
  ];
  return (
    <section className="section" id="governed" aria-labelledby="governed-h">
      <div className="wrap">
        <div className="section-head lp-head-wide">
          <h2 id="governed-h">The agent never holds a blank cheque.</h2>
          <p>{m4.body}</p>
          <p className="lp-role">
            The agent&apos;s role can sign one call, <code className="lp-code">{m4.roleCall}</code>, and nothing else.
          </p>
        </div>
        <div className="grid lp-split">
          <div className="span-6">
            <div className="ui ui-ledger lp-ledger">
              <div className="lp-ledger__head">
                <span>Governed account</span>
                <span className="mono muted">{CLAIMS.SEPOLIA.live ? "Bloxchain · Sepolia" : "Bloxchain"}</span>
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
                      5 USDC to <span className="mono">alice-7k2q.soter-demo.eth</span>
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
          <div className="span-6 start-7">
            <NoTalk />
          </div>
        </div>
        <Tested />
      </div>
    </section>
  );
}
