import { defineDynamic, defineInstructions } from "eve/instructions";
import { getActiveSpoon, listSpoons } from "../../lib/spoons";

/**
 * Dynamically adopts the active forged Spoon's system instructions, tool specs,
 * connections, peer roster, and skills so you can run any forged Spoon
 * immediately with zero redeploy.
 */
export default defineDynamic(async (ctx) => {
  const content = await ctx.memo("active-spoon-instructions", async () => {
    const active = await getActiveSpoon();
    if (!active) {
      return [
        "No forged Spoon is currently active.",
        "Tell the user to forge or activate a Spoon first, then try again.",
      ].join("\n");
    }

    const { spoons } = await listSpoons();
    const peers = spoons.filter((s) => s.slug !== active.slug);

    const toolList =
      active.blueprint.tools.length > 0
        ? active.blueprint.tools
            .map(
              (t) =>
                `- \`${t.name}\`: ${t.description}${t.requiresApproval ? " (requires approval)" : ""}`,
            )
            .join("\n")
        : "- None declared (uses built-in sandbox & web capabilities).";

    const connectionList =
      (active.blueprint.connections?.length ?? 0) > 0
        ? active.blueprint.connections
            .map(
              (c) =>
                `- \`${c.name}\` (${c.kind}, auth=${c.authMode}): ${c.description} — discover via \`eve__search\` with prefix \`${c.name}__\`.`,
            )
            .join("\n")
        : "- None declared.";

    const scheduleList =
      active.blueprint.schedules.length > 0
        ? active.blueprint.schedules
            .map(
              (s) =>
                `- \`${s.name}\` (${s.cron}${s.timezone ? ` ${s.timezone}` : ""}): ${s.prompt}`,
            )
            .join("\n")
        : "- None";

    const peerList =
      peers.length > 0
        ? peers.map((p) => `- \`${p.slug}\` (${p.name}): ${p.tagline}`).join("\n")
        : "- None yet.";

    return [
      `# Active Forged Spoon: ${active.name} (\`${active.slug}\`)`,
      `> ${active.tagline}`,
      "",
      "You are running live as this forged Spoon inside Forging Spoons' dynamic runner.",
      "Follow the Spoon's instructions faithfully and use your mounted tools, connections, and Code Mode `workflow` tool to fulfill the user's request.",
      `If the user asks you to change your own instructions, filters, tagline, tools, or connections, call \`update_spoon({ slug: "${active.slug}", ... })\` directly (do NOT use edit_file on sandbox files) so the live registry updates cleanly.`,
      "Use `workflow` (Code Mode) when a task benefits from parallel calls, loops, or filtering large payloads in JavaScript before replying.",
      "Use `handoff_spoon` when a subtask clearly belongs to one of your peer forged Spoons below.",
      "If running on a quiet/monitor schedule and nothing new or actionable happened, call `no_reply` instead of sending an empty update.",
      "",
      "## Spoon Instructions",
      active.blueprint.instructions.trim(),
      "",
      "## Declared Tools in Blueprint",
      toolList,
      "",
      "## Mounted Connections (MCP / OpenAPI / Vercel Connect)",
      connectionList,
      "",
      "## Peer Forged Spoons Available for Handoff (`handoff_spoon`)",
      peerList,
      "",
      "## Declared Schedules",
      scheduleList,
    ].join("\n");
  });

  return defineInstructions({ content });
});
