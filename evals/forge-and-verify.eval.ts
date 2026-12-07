import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description:
    "Forges a new eve agent ('Spoon'), verifies it in the sandbox, and requests human approval before shipping.",
  async test(t) {
    const turn = await t.send(
      "Forge a minimal eve agent with slug 'ping-spoon' that has a single ping tool returning { ok: true, pong: true }, verify it in the sandbox, and report the verification score. Do not ship it yet.",
    );
    t.succeeded();
    t.calledTool("forge_spoon");
    t.calledTool("verify_spoon");
    t.check(turn.reply ?? "", includes("ping-spoon"));
  },
});
