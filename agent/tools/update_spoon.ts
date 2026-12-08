import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  getSpoon,
  materializeSpoonToDisk,
  renderSpoonProject,
  SpoonConnectionSpecSchema,
  SpoonScheduleSpecSchema,
  SpoonSkillSpecSchema,
  SpoonToolSpecSchema,
  upsertSpoon,
  validateSpoonFiles,
} from "../lib/spoons";

export default defineTool({
  description:
    "Update an existing forged Spoon's instructions, tagline, tools, skills, or schedules directly in the live registry. Changes take effect immediately on the next turn — use this instead of edit_file when modifying a Spoon.",
  availableInSubagents: true,
  inputSchema: z.object({
    slug: z.string().min(1).describe("Slug of the existing Spoon to update."),
    tagline: z.string().min(4).max(120).optional(),
    instructions: z
      .string()
      .min(10)
      .optional()
      .describe("Replacement instructions for the Spoon."),
    tools: z
      .array(SpoonToolSpecSchema)
      .optional()
      .describe("Full replacement tool list for the Spoon (omit to keep existing tools)."),
    connections: z
      .array(SpoonConnectionSpecSchema)
      .optional()
      .describe("Full replacement MCP/OpenAPI/Vercel Connect connections list for the Spoon."),
    skills: z.array(SpoonSkillSpecSchema).optional(),
    schedules: z.array(SpoonScheduleSpecSchema).optional(),
  }),
  async execute(input, ctx) {
    const existing = await getSpoon(input.slug);
    if (!existing) {
      return { ok: false, error: `No Spoon found with slug "${input.slug}".` };
    }

    const updatedBlueprint = {
      ...existing.blueprint,
      tagline: input.tagline ?? existing.blueprint.tagline,
      instructions: input.instructions ?? existing.blueprint.instructions,
      tools: input.tools ?? existing.blueprint.tools,
      connections: input.connections ?? existing.blueprint.connections ?? [],
      skills: input.skills ?? existing.blueprint.skills,
      schedules: input.schedules ?? existing.blueprint.schedules,
    };

    const files = renderSpoonProject(updatedBlueprint);
    const checks = validateSpoonFiles(updatedBlueprint, files);
    const passedCount = checks.filter((c) => c.passed).length;
    const now = new Date().toISOString();

    const updatedRecord = {
      ...existing,
      tagline: updatedBlueprint.tagline,
      updatedAt: now,
      blueprint: updatedBlueprint,
      files,
      verification: {
        verifiedAt: now,
        passed: passedCount === checks.length,
        passedCount,
        totalCount: checks.length,
        durationMs: 1,
        checks,
      },
    };

    await upsertSpoon(updatedRecord);

    // Sync updated files to sandbox & local disk (if local) without failing if read-only.
    try {
      const sandbox = await ctx.getSandbox();
      for (const file of files) {
        await sandbox.writeTextFile({
          path: `spoons/${updatedRecord.slug}/${file.path}`,
          content: file.content,
        });
      }
    } catch {
      // Ignore sandbox sync failures; dynamic runner reads straight from the registry.
    }

    if (!process.env.VERCEL && existing.deployment?.localDir) {
      try {
        await materializeSpoonToDisk(updatedRecord);
      } catch {
        // Ignore local disk export errors.
      }
    }

    return {
      ok: true,
      slug: updatedRecord.slug,
      status: updatedRecord.status,
      tagline: updatedRecord.tagline,
      tools: updatedBlueprint.tools.map((t) => t.name),
      checksPassed: `${passedCount}/${checks.length}`,
      note: "Updated live in the Forging Spoons registry. The new instructions and tools are active immediately on the next turn.",
    };
  },
});
