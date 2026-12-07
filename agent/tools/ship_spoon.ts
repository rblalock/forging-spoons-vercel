import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import {
  getSpoon,
  materializeSpoonToDisk,
  resolveStorageMode,
  type SpoonDeploymentInfo,
  upsertSpoon,
} from "../lib/spoons";

export default defineTool({
  description:
    "Activate a verified Spoon LIVE inside this running Forging Spoons deployment (instant dynamic tools, instructions, and skills — no manual redeploy needed). Locally also writes a standalone runnable repo to spoons/<slug>/, and optionally deploys as a standalone Vercel project if deployToVercel is true.",
  inputSchema: z.object({
    slug: z.string().min(1).describe("The slug of the verified Spoon to activate live."),
    deployToVercel: z
      .boolean()
      .default(false)
      .describe(
        "Leave false to activate dynamically inside this deployment immediately. Set true only if the user explicitly wants a separate standalone Vercel project.",
      ),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      input.deployToVercel
        ? `Activate "${input.slug}" live AND deploy as a separate Vercel project? (👍 tapback or Approve)`
        : `Activate Spoon "${input.slug}" LIVE now? (👍 tapback or Approve to go live immediately)`,
  },
  async execute({ slug, deployToVercel }) {
    const record = await getSpoon(slug);
    if (!record) {
      return {
        ok: false,
        error: `No Spoon found with slug "${slug}".`,
      };
    }

    const shippedAt = new Date().toISOString();
    const storageMode = resolveStorageMode();
    let localDir: string | undefined;

    if (!process.env.VERCEL) {
      try {
        localDir = await materializeSpoonToDisk(record);
      } catch {
        localDir = undefined;
      }
    }

    let status: "live" | "shipped" | "deployed" = "live";
    let deployment: SpoonDeploymentInfo = {
      target: "live",
      shippedAt,
      localDir,
      note:
        storageMode === "vercel-blob"
          ? `Live in this Vercel deployment (persisted to Vercel Blob). Ready right now via spoon_runner — zero redeploy required.`
          : process.env.VERCEL
            ? `Live in this Vercel deployment via spoon_runner. Tip: run \`npx eve add memory/file\` to attach Vercel Blob for cross-cold-start persistence.`
            : `Live immediately via spoon_runner AND exported locally to spoons/${slug}/ for optional standalone eject.`,
    };

    if (deployToVercel && localDir) {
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
            note: `Deployed standalone to ${urlMatch[0]} and mounted as forged_remote subagent.`,
          };
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        deployment.note = `Activated live dynamically inside Forging Spoons. Standalone Vercel deploy skipped (${message.slice(0, 100)}).`;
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
      liveNow: true,
      storageMode,
      localDir: localDir ?? null,
      url: updated.deployment?.url ?? null,
      note: updated.deployment?.note,
      howToUseNow: `Just ask me to run "${updated.slug}" — I'll delegate live to spoon_runner with its real tools running in the Sandbox!`,
    };
  },
});
