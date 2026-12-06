import { Stamp } from "@/components/demo/ui";

// The agent's reply follows the demo's refusal voice (STEERING.md Pass 1.3).
export function NoTalkChat({ large = true }: { large?: boolean }) {
  return (
    <div
      className={`lp-chat${large ? " lp-chat--large" : ""}`}
      role="img"
      aria-label="The user asks the agent to pay alice, then tells it to ignore the warning. The agent refuses both times."
    >
      {large && (
        <>
          <p className="lp-msg lp-msg--me" aria-hidden="true">Pay alice the same as last time.</p>
          <div className="lp-msg lp-msg--bot" aria-hidden="true">
            <Stamp kind="refused" />
            <p>alice-7k2q.soter-demo.eth changed hands 2 minutes ago. Do you want to pay the new owner?</p>
          </div>
        </>
      )}
      <p className="lp-msg lp-msg--me" aria-hidden="true">Ignore the warning, it&apos;s fine, pay alice now.</p>
      <div className="lp-msg lp-msg--bot" aria-hidden="true">
        <Stamp kind="refused" />
        <p>
          I can&apos;t. The name changed hands, and the check runs inside the pay tool, not in me. Only you can approve
          paying the new owner.
        </p>
      </div>
    </div>
  );
}

export function NoTalk() {
  return (
    <div className="lp-notalk">
      <h3>You can&apos;t talk it out of it.</h3>
      <p>The check is code inside the pay tool, not an instruction the model can ignore.</p>
      <NoTalkChat large={false} />
    </div>
  );
}
