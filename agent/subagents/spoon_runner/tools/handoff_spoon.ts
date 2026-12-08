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
    "use workflow";
    const prep = await preparePeerHandoff(targetSlug);
    if (!prep.peer) {
      return { ok: false, error: `Peer Spoon "${targetSlug}" does not exist.` };
    }

    try {
      const child = ctx.agent("peer_spoon", {
        model: prep.peer.model,
      });
      const response = await child.send(message, { signal: ctx.abortSignal });
      const result = await response.result();
      return {
        ok: result.status === "completed",
        peerSlug: prep.peer.slug,
        peerName: prep.peer.name,
        status: result.status,
        reply: result.reply ?? "",
        error: result.error?.message,
      };
    } finally {
      if (prep.previousSlug && prep.previousSlug !== targetSlug) {
        await restoreActiveSpoon(prep.previousSlug);
      }
    }
  },
});

async function preparePeerHandoff(targetSlug: string): Promise<{
  previousSlug: string | null;
  peer: { slug: string; name: string; model: string } | null;
}> {
  "use step";
  const peer = await getSpoon(targetSlug);
  if (!peer) return { previousSlug: null, peer: null };
  const previous = await getActiveSpoon();
  await setActiveSpoon(targetSlug);
  return {
    previousSlug: previous?.slug ?? null,
    peer: {
      slug: peer.slug,
      name: peer.name,
      model: peer.blueprint.model,
    },
  };
}

async function restoreActiveSpoon(slug: string): Promise<void> {
  "use step";
  await setActiveSpoon(slug).catch(() => {});
}
