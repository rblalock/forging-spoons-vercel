import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { deleteSpoon } from "../lib/spoons";

export default defineTool({
  description:
    "Permanently delete a forged Spoon from the live registry (Blob / local disk). Requires human approval.",
  availableInSubagents: true,
  inputSchema: z.object({
    slug: z.string().min(2).describe("Slug of the forged Spoon to delete."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) => `Delete forged agent "${input.slug}" permanently?`,
  },
  async execute({ slug }) {
    const deleted = await deleteSpoon(slug);
    if (!deleted) {
      return { ok: false, error: `No forged Spoon found with slug "${slug}".` };
    }
    return {
      ok: true,
      deletedSlug: slug,
      deletedName: deleted.name,
    };
  },
});
