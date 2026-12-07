import { defineTool } from "eve/tools";
import { z } from "zod";
import { getSpoon } from "../lib/spoons";

export default defineTool({
  description: "Read the contents of a generated file inside a forged Spoon.",
  inputSchema: z.object({
    slug: z.string().min(1),
    filePath: z
      .string()
      .min(1)
      .describe("Relative path inside the Spoon project, e.g. agent/agent.ts or agent/instructions.md."),
  }),
  async execute({ slug, filePath }) {
    const record = await getSpoon(slug);
    if (!record) {
      return { ok: false, error: `No Spoon found with slug "${slug}".` };
    }
    const file = record.files.find((f) => f.path === filePath);
    if (!file) {
      return {
        ok: false,
        error: `File "${filePath}" not found in "${slug}". Available files: ${record.files.map((f) => f.path).join(", ")}`,
      };
    }
    return { ok: true, slug, path: file.path, content: file.content };
  },
});
