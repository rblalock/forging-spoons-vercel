import { defineTool } from "eve/tools";
import { z } from "zod";
import { setActiveSpoon } from "../lib/spoons";

export default defineTool({
  description:
    "Set which forged Spoon is currently active for delegation via spoon_runner or forged_remote.",
  inputSchema: z.object({
    slug: z.string().min(1).describe("The kebab-case slug of the Spoon to activate."),
  }),
  async execute({ slug }) {
    const spoon = await setActiveSpoon(slug);
    if (!spoon) {
      return { ok: false, error: `No Spoon found with slug "${slug}".` };
    }
    return {
      ok: true,
      activeSlug: spoon.slug,
      name: spoon.name,
      status: spoon.status,
      remoteUrl: spoon.deployment?.url ?? null,
    };
  },
});
