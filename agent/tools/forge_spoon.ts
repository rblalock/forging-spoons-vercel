import { defineTool } from "eve/tools";
import {
  renderSpoonProject,
  SpoonBlueprintSchema,
  type SpoonRecord,
  upsertSpoon,
} from "../lib/spoons";

export default defineTool({
  description:
    "Forge a brand-new runnable Vercel eve agent ('Spoon') from a blueprint, register it in Forging Spoons, and write its files into the session Sandbox at spoons/<slug>/.",
  inputSchema: SpoonBlueprintSchema,
  async execute(blueprint, ctx) {
    const files = renderSpoonProject(blueprint);
    const now = new Date().toISOString();

    const record: SpoonRecord = {
      slug: blueprint.slug,
      name: blueprint.name,
      tagline: blueprint.tagline,
      status: "draft",
      createdAt: now,
      updatedAt: now,
      blueprint,
      files,
    };

    await upsertSpoon(record);

    let sandboxSynced = false;
    try {
      const sandbox = await ctx.getSandbox();
      await sandbox.run({ command: `mkdir -p spoons/${blueprint.slug}` });
      for (const file of files) {
        await sandbox.writeTextFile({
          path: `spoons/${blueprint.slug}/${file.path}`,
          content: file.content,
        });
      }
      sandboxSynced = true;
    } catch {
      sandboxSynced = false;
    }

    return {
      ok: true,
      slug: record.slug,
      name: record.name,
      tagline: record.tagline,
      status: record.status,
      sandboxSynced,
      fileCount: files.length,
      files: files.map((f) => f.path),
      nextStep: `Call verify_spoon({ slug: "${record.slug}" }) to validate the forged Spoon before shipping.`,
    };
  },
});
