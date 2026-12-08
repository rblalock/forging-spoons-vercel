import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  getSpoon,
  type SpoonVerificationCheck,
  type SpoonVerificationReport,
  upsertSpoon,
  validateSpoonFiles,
} from "../lib/spoons";

export default defineTool({
  description:
    "Verify a forged Spoon against eve@1.9.0 authoring rules and run syntax/sanity checks inside the isolated Sandbox.",
  inputSchema: z.object({
    slug: z.string().min(1).describe("The kebab-case slug of the Spoon to verify."),
  }),
  async execute({ slug }, ctx) {
    const started = Date.now();
    const record = await getSpoon(slug);
    if (!record) {
      return {
        ok: false,
        error: `No Spoon found with slug "${slug}". Call list_spoons to see available Spoons.`,
      };
    }

    const checks: SpoonVerificationCheck[] = validateSpoonFiles(
      record.blueprint,
      record.files,
    );

    // Sandbox verification: ensure files exist in sandbox and syntax-check TS files when Node is available.
    try {
      const sandbox = await ctx.getSandbox();
      for (const file of record.files) {
        await sandbox.writeTextFile({
          path: `spoons/${slug}/${file.path}`,
          content: file.content,
        });
      }

      const pkgCheck = await sandbox.run({
        command: `test -f spoons/${slug}/package.json && test -f spoons/${slug}/agent/agent.ts && test -f spoons/${slug}/agent/instructions.md`,
      });
      checks.push({
        name: "sandbox workspace files materialized",
        passed: pkgCheck.exitCode === 0,
        detail:
          pkgCheck.exitCode === 0
            ? `${record.files.length} files written in sandbox at spoons/${slug}/`
            : `Missing expected files (exit ${pkgCheck.exitCode})`,
      });

      const nodeCheck = await sandbox.run({ command: "command -v node" });
      if (nodeCheck.exitCode === 0) {
        const tsFiles = record.files.filter((f) => f.path.endsWith(".ts"));
        const failures: string[] = [];
        for (const file of tsFiles) {
          const res = await sandbox.run({
            command: `node --check "spoons/${slug}/${file.path}"`,
          });
          if (res.exitCode !== 0) {
            failures.push(`${file.path}: ${(res.stderr || res.stdout).trim().slice(0, 140)}`);
          }
        }
        checks.push({
          name: "TypeScript syntax check (node --check)",
          passed: failures.length === 0,
          detail:
            failures.length === 0
              ? `${tsFiles.length} TypeScript module(s) parsed cleanly`
              : failures.join(" | "),
        });
      } else {
        const jsonFiles = record.files.filter((f) => f.path.endsWith(".json"));
        let jsonOk = true;
        for (const f of jsonFiles) {
          try {
            JSON.parse(f.content);
          } catch {
            jsonOk = false;
          }
        }
        checks.push({
          name: "JSON & manifest integrity check",
          passed: jsonOk,
          detail: jsonOk
            ? `${jsonFiles.length} JSON manifest(s) valid`
            : "Malformed JSON manifest detected",
        });
      }
    } catch (err) {
      checks.push({
        name: "sandbox verification",
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }

    const passedCount = checks.filter((c) => c.passed).length;
    const passed = passedCount === checks.length;
    const report: SpoonVerificationReport = {
      verifiedAt: new Date().toISOString(),
      passed,
      passedCount,
      totalCount: checks.length,
      durationMs: Date.now() - started,
      checks,
    };

    const preservedLive =
      record.status === "live" || record.status === "shipped" || record.status === "deployed";
    const updated = await upsertSpoon({
      ...record,
      status: passed ? (preservedLive ? record.status : "verified") : "draft",
      updatedAt: report.verifiedAt,
      verification: report,
    });

    return {
      ok: passed,
      slug: updated.slug,
      status: updated.status,
      score: `${report.passedCount}/${report.totalCount}`,
      durationMs: report.durationMs,
      checks: report.checks,
      nextStep: passed
        ? `Ready to ship! Ask the user and call ship_spoon({ slug: "${updated.slug}", deployToVercel: false }) (or true to deploy to Vercel).`
        : "Fix the failing checks by updating the blueprint with forge_spoon and re-running verify_spoon.",
    };
  },
});
