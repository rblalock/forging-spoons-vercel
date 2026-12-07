import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import {
  getSpoon,
  materializeSpoonToDisk,
  type SpoonDeploymentInfo,
  upsertSpoon,
} from "../lib/spoons";

export default defineTool({
  description:
    "Ship an approved Spoon by materializing its standalone runnable eve repository to spoons/<slug>/ and optionally deploying it live to Vercel.",
  inputSchema: z.object({
    slug: z.string().min(1).describe("The slug of the verified Spoon to ship."),
    deployToVercel: z
      .boolean()
      .default(false)
      .describe("When true, deploy the materialized Spoon to Vercel via Vercel CLI."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      input.deployToVercel
        ? `Ship & deploy Spoon "${input.slug}" to Vercel? (👍 tapback or Approve to deploy)`
        : `Ship Spoon "${input.slug}" to ./spoons/${input.slug}? (👍 tapback or Approve to materialize)`,
  },
  async execute({ slug, deployToVercel }) {
    const record = await getSpoon(slug);
    if (!record) {
      return {
        ok: false,
        error: `No Spoon found with slug "${slug}".`,
      };
    }

    const localDir = await materializeSpoonToDisk(record);
    const shippedAt = new Date().toISOString();

    let deployment: SpoonDeploymentInfo = {
      target: "local",
      shippedAt,
      localDir,
      note: `Run locally with: cd spoons/${slug} && npm install && npx eve dev`,
    };
    let status: "shipped" | "deployed" = "shipped";

    if (deployToVercel) {
      try {
        const { execFile } = await import("node:child_process");
        const { promisify } = await import("node:util");
        const execFileAsync = promisify(execFile);

        const args = ["deploy", "--yes"];
        if (process.env.VERCEL_TOKEN) {
          args.push("--token", process.env.VERCEL_TOKEN);
        }

        const { stdout, stderr } = await execFileAsync("vercel", args, {
          cwd: localDir,
          env: { ...process.env, AI_AGENT: "eve" },
          timeout: 120_000,
        });

        const combined = `${stdout}\n${stderr}`;
        const urlMatch = combined.match(/https:\/\/[a-zA-Z0-9.-]+\.vercel\.app/);
        if (urlMatch) {
          status = "deployed";
          deployment = {
            target: "vercel",
            shippedAt,
            localDir,
            url: urlMatch[0],
            note: `Deployed live to ${urlMatch[0]} and mounted as forged_remote subagent.`,
          };
        } else {
          deployment = {
            target: "local",
            shippedAt,
            localDir,
            note: `Materialized locally; Vercel CLI finished without a deployment URL. Run: cd spoons/${slug} && npx eve deploy`,
          };
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        deployment = {
          target: "local",
          shippedAt,
          localDir,
          note: `Materialized locally at ${localDir}. Automatic Vercel deploy unavailable in this runtime (${message.slice(0, 120)}). Deploy anytime with: cd spoons/${slug} && npx eve link && npx eve deploy`,
        };
      }
    }

    const updated = await upsertSpoon({
      ...record,
      status,
      updatedAt: shippedAt,
      deployment,
    });

    return {
      ok: true,
      slug: updated.slug,
      status: updated.status,
      localDir,
      url: updated.deployment?.url ?? null,
      note: updated.deployment?.note,
      runCommand: `cd spoons/${slug} && npm install && npx eve dev`,
      deployCommand: `cd spoons/${slug} && npx eve link && npx eve deploy`,
    };
  },
});
