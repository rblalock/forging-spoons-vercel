import { defineDynamic, defineInstructions } from "eve/instructions";
import { getActiveSpoon } from "../../../../lib/spoons";

export default defineDynamic(async (ctx) => {
  const content = await ctx.memo("peer-spoon-instructions", async () => {
    const active = await getActiveSpoon();
    if (!active) {
      return "No peer forged Spoon is active.";
    }
    return [
      `# Peer Forged Spoon: ${active.name} (\`${active.slug}\`)`,
      `> ${active.tagline}`,
      "",
      "You were invoked via a Spoon-to-Spoon handoff from another forged agent.",
      "Complete the requested subtask concisely using your mounted tools and return a crisp structured answer.",
      "",
      "## Instructions",
      active.blueprint.instructions.trim(),
    ].join("\n");
  });

  return defineInstructions({ content });
});
