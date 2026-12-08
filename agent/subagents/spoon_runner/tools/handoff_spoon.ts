import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { getActiveSpoon, getSpoon, setActiveSpoon } from "../../../lib/spoons";

/**
 * Spoon-to-Spoon handoff tool: lets any running forged Spoon delegate a subtask
 * to another forged Spoon in the registry and restore itself cleanly afterward.
 */
export default defineWorkflowTool({
  description:
    "Hand off a subtask to another forged Spoon in the Forging Spoons registry and get its answer back.",
  inputSchema: z.object({
    targetSlug: z.string().min(2).describe("Slug of the peer forged Spoon to delegate to."),
    message: z.string().min(1).describe("Self-contained task or question for the peer Spoon."),
  }),
  async execute({ targetSlug, message }, ctx) {
    const peer = await getSpoon(targetSlug);
    if (!peer) {
      return { ok: false, error: `Peer Spoon "${targetSlug}" does not exist.` };
    }

    const previous = await getActiveSpoon();
    await setActiveSpoon(targetSlug);
    try {
      const child = ctx.agent("peer_spoon", {
        model: peer.blueprint.model,
      });
      const response = await child.send(message, { signal: ctx.abortSignal });
      const result = await response.result();
      return {
        ok: result.status === "completed",
        peerSlug: peer.slug,
        peerName: peer.name,
        status: result.status,
        reply: result.reply ?? "",
        error: result.error?.message,
      };
    } finally {
      if (previous && previous.slug !== targetSlug) {
        await setActiveSpoon(previous.slug).catch(() => {});
      }
    }
  },
});
