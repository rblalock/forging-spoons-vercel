import { defineTool } from "eve/tools";
import { z } from "zod";
import { listSpoons } from "../lib/spoons";

export default defineTool({
  description: "List all forged Spoons in the registry with their status, verification score, tools, and deployment URL.",
  inputSchema: z.object({}),
  async execute() {
    const { activeSlug, spoons } = await listSpoons();
    return {
      activeSlug,
      count: spoons.length,
      spoons: spoons.map((s) => ({
        slug: s.slug,
        name: s.name,
        tagline: s.tagline,
        status: s.status,
        active: s.slug === activeSlug,
        model: s.blueprint.model,
        tools: s.blueprint.tools.map((t) => t.name),
        schedules: s.blueprint.schedules.map((sc) => `${sc.name} (${sc.cron})`),
        includePhoton: s.blueprint.includePhoton,
        verification: s.verification
          ? `${s.verification.passedCount}/${s.verification.totalCount}`
          : "unverified",
        url: s.deployment?.url ?? null,
        localDir: s.deployment?.localDir ?? null,
      })),
    };
  },
});
