import { defineDynamic, defineInstructions } from "eve/instructions";
import { getActiveSpoon } from "../../lib/spoons";

/**
 * Dynamically adopts the active forged Spoon's system instructions, tool specs,
 * and skills so you can test-drive any forged Spoon immediately — even locally.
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

    const toolList =
      active.blueprint.tools.length > 0
        ? active.blueprint.tools
            .map(
              (t) =>
                `- \`${t.name}\`: ${t.description}${t.requiresApproval ? " (requires approval)" : ""}`,
            )
            .join("\n")
        : "- None declared (uses built-in sandbox & web capabilities).";

    const scheduleList =
      active.blueprint.schedules.length > 0
        ? active.blueprint.schedules
            .map((s) => `- \`${s.name}\` (${s.cron}): ${s.prompt}`)
            .join("\n")
        : "- None";

    return [
      `# Active Forged Spoon: ${active.name} (\`${active.slug}\`)`,
      `> ${active.tagline}`,
      "",
      "You are running live as this forged Spoon inside Forging Spoons' dynamic runner.",
      "Follow the Spoon's instructions faithfully and use your mounted tools to fulfill the user's request.",
      `If the user asks you to change your own instructions, filters, tagline, or tool code, call update_spoon({ slug: "${active.slug}", ... }) directly (do NOT use edit_file on sandbox files) so the live registry updates cleanly.`,
      "",
      "## Spoon Instructions",
      active.blueprint.instructions.trim(),
      "",
      "## Declared Tools in Blueprint",
      toolList,
      "",
      "## Declared Schedules",
      scheduleList,
    ].join("\n");
  });

  return defineInstructions({ content });
});
