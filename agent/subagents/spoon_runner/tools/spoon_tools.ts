import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import {
  buildSandboxToolRunnerScript,
  buildZodSchemaForTool,
  getActiveSpoon,
  type SpoonToolSpec,
} from "../../../lib/spoons";

/**
 * Dynamically materializes every tool defined by the active forged Spoon as a
 * first-class typed eve tool whose implementation runs live inside the isolated
 * Sandbox — no manual redeploy required.
 */
export default defineDynamic(async (ctx) => {
  const activeTools = await ctx.memo("active-spoon-tools", async () => {
    const active = await getActiveSpoon();
    if (!active) return null;
    return {
      slug: active.slug,
      tools: active.blueprint.tools,
    };
  });

  if (!activeTools || activeTools.tools.length === 0) return null;

  const toolMap: Record<string, ReturnType<typeof defineTool>> = {};

  for (const spec of activeTools.tools as SpoonToolSpec[]) {
    const runnerScript = buildSandboxToolRunnerScript(spec);
    const scriptPath = `.forging-spoons-run/${activeTools.slug}/${spec.name}.ts`;

    toolMap[spec.name] = defineTool({
      description: spec.description,
      inputSchema: buildZodSchemaForTool(spec),
      approval: spec.requiresApproval
        ? {
            request: always(),
            prompt: ({ input }) =>
              `${spec.approvalPrompt ?? `Approve ${spec.name}?`} ${JSON.stringify(input)}`,
          }
        : undefined,
      async execute(input, toolCtx) {
        const sandbox = await toolCtx.getSandbox();
        await sandbox.writeTextFile({ path: scriptPath, content: runnerScript });
        const result = await sandbox.run({
          command: `node "${scriptPath}"`,
          env: {
            SPOON_TOOL_INPUT: JSON.stringify(input ?? {}),
          },
        });

        if (result.exitCode !== 0) {
          return {
            ok: false,
            tool: spec.name,
            exitCode: result.exitCode,
            error: (result.stderr || result.stdout).trim().slice(0, 1200),
          };
        }

        const marker = "__SPOON_RESULT__";
        const idx = result.stdout.lastIndexOf(marker);
        if (idx >= 0) {
          const jsonText = result.stdout.slice(idx + marker.length).trim();
          try {
            return JSON.parse(jsonText) as unknown;
          } catch {
            return { ok: true, output: jsonText };
          }
        }
        return { ok: true, output: result.stdout.trim() };
      },
    });
  }

  return toolMap;
});
