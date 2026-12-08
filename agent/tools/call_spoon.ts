import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { getSpoon, setActiveSpoon } from "../lib/spoons";

/**
 * Durable workflow tool that runs any forged Spoon by slug on its own declared
 * AI Gateway model — supporting parallel/sequential orchestration, OAuth
 * sign-in pauses, and HITL approvals across cold starts.
 */
export default defineWorkflowTool({
  description:
    "Run any forged Spoon by slug with a task/message using that Spoon's declared model, tools, connections, and skills. Prefer this for running a specific Spoon or coordinating multiple Spoons.",
  inputSchema: z.object({
    slug: z.string().min(2).describe("Slug of the forged Spoon to invoke."),
    message: z
      .string()
      .min(1)
      .describe("The prompt or task to hand to the forged Spoon."),
  }),
  async execute({ slug, message }, ctx) {
    "use workflow";
    const normalized = slug.trim().toLowerCase();
    if (normalized === "builder") {
      return {
        ok: false,
        error: `"builder" is the root Forging Spoons agent — handle builder tasks directly instead of calling call_spoon.`,
      };
    }
    const spoon = await loadAndActivateSpoon(normalized);
    if (!spoon) {
      return {
        ok: false,
        error: `No forged Spoon found with slug "${normalized}". Call list_spoons to inspect available agents.`,
      };
    }

    const child = ctx.agent("spoon_runner", {
      model: spoon.model,
    });
    const response = await child.send(message, {
      signal: ctx.abortSignal,
    });
    const result = await response.result();

    return {
      ok: result.status === "completed",
      slug: spoon.slug,
      name: spoon.name,
      model: spoon.model,
      status: result.status,
      reply: result.reply ?? "",
      error: result.error?.message,
    };
  },
});

async function loadAndActivateSpoon(slug: string): Promise<{
  slug: string;
  name: string;
  model: string;
} | null> {
  "use step";
  const spoon = await getSpoon(slug);
  if (!spoon) return null;
  await setActiveSpoon(slug);
  return {
    slug: spoon.slug,
    name: spoon.name,
    model: spoon.blueprint.model,
  };
}
