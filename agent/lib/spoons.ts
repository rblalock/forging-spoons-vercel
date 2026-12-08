import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MemoryDocumentBackend } from "eve/memory/file";
import { z } from "zod";

export const SpoonToolSpecSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/, "Use snake_case tool names like fetch_hn_top."),
  description: z.string().min(5),
  requiresApproval: z.boolean().default(false),
  approvalPrompt: z.string().optional(),
  inputFields: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
        type: z.enum(["string", "number", "boolean"]),
        description: z.string(),
        optional: z.boolean().default(false),
      }),
    )
    .default([]),
  implementation: z
    .string()
    .min(1)
    .describe(
      "TypeScript body of the async execute(input, ctx) function. Return a JSON-serializable object.",
    ),
});

export const SpoonSkillSpecSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9-]+$/, "Use kebab-case skill names like morning-brief."),
  description: z.string().min(5),
  body: z.string().min(10),
});

export const SpoonScheduleSpecSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/, "Use snake_case schedule names like daily_digest."),
  cron: z.string().min(5),
  timezone: z.string().optional(),
  prompt: z.string().min(5),
});

export const SpoonConnectionSpecSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9-]{1,32}$/, "Use lowercase kebab-case connection names like linear, github, or docs."),
  kind: z.enum(["mcp", "openapi"]),
  description: z.string().min(5),
  url: z
    .string()
    .url()
    .describe("MCP server endpoint URL (for kind='mcp') or OpenAPI spec URL (for kind='openapi')."),
  baseUrl: z
    .string()
    .url()
    .optional()
    .describe("Optional OpenAPI base URL override when kind='openapi'."),
  authMode: z
    .enum(["none", "vercel-connect-user", "vercel-connect-app", "env-bearer"])
    .default("none"),
  connectorUid: z
    .string()
    .optional()
    .describe("Vercel Connect UID such as 'linear/my-agent' or 'api-key/todoist'."),
  envVar: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*$/)
    .optional()
    .describe("Environment variable name holding a Bearer token (only for authMode='env-bearer')."),
  approval: z.enum(["never", "once", "always"]).default("once"),
});

export const SpoonEvalSpecSchema = z.object({
  name: z.string().min(2),
  prompt: z.string().min(3),
  expectedTool: z.string().optional(),
  expectedSubstring: z.string().optional(),
});

export const RESERVED_SPOON_SLUGS = new Set([
  "builder",
  "forging-spoons",
  "spoon-runner",
  "spoon_runner",
  "peer-spoon",
  "peer_spoon",
]);

export const SpoonBlueprintSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "Use lowercase kebab-case slug, 2-41 chars.")
    .refine(
      (slug) => !RESERVED_SPOON_SLUGS.has(slug.toLowerCase()),
      "That slug is reserved for a built-in Forging Spoons agent. Pick a distinct kebab-case slug.",
    ),
  name: z.string().min(2).max(60),
  tagline: z.string().min(4).max(120),
  model: z.string().default("openai/gpt-6-luna-fast"),
  reasoning: z.enum(["low", "medium", "high"]).default("medium"),
  instructions: z.string().min(20),
  includePhoton: z.boolean().default(false),
  tools: z.array(SpoonToolSpecSchema).default([]),
  connections: z.array(SpoonConnectionSpecSchema).default([]),
  skills: z.array(SpoonSkillSpecSchema).default([]),
  schedules: z.array(SpoonScheduleSpecSchema).default([]),
  evals: z.array(SpoonEvalSpecSchema).default([]),
});

export type SpoonBlueprint = z.infer<typeof SpoonBlueprintSchema>;
export type SpoonToolSpec = z.infer<typeof SpoonToolSpecSchema>;
export type SpoonConnectionSpec = z.infer<typeof SpoonConnectionSpecSchema>;

export interface SpoonFile {
  path: string;
  content: string;
}

export interface SpoonVerificationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface SpoonVerificationReport {
  verifiedAt: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  durationMs: number;
  checks: SpoonVerificationCheck[];
}

export interface SpoonDeploymentInfo {
  target: "live" | "local" | "vercel";
  shippedAt: string;
  localDir?: string;
  url?: string;
  note?: string;
}

export type SpoonStatus = "draft" | "verified" | "live" | "shipped" | "deployed";

export interface SpoonRecord {
  slug: string;
  name: string;
  tagline: string;
  status: SpoonStatus;
  createdAt: string;
  updatedAt: string;
  blueprint: SpoonBlueprint;
  files: SpoonFile[];
  verification?: SpoonVerificationReport;
  deployment?: SpoonDeploymentInfo;
}

export interface SpoonRegistryData {
  version: 1;
  activeSlug: string | null;
  spoons: Record<string, SpoonRecord>;
}

const DEFAULT_REGISTRY: SpoonRegistryData = {
  version: 1,
  activeSlug: null,
  spoons: {},
};

let memoryRegistry: SpoonRegistryData | null = null;
let blobBackendPromise: Promise<MemoryDocumentBackend | null> | null = null;
let lastBlobVersion: string | null = null;

const REGISTRY_BLOB_KEY = "registry-v1";

export function isVercelBlobConfigured(): boolean {
  return Boolean(
    process.env.VERCEL &&
      (process.env.EVE_MEMORY_BLOB_STORE_ID ||
        process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN ||
        process.env.BLOB_STORE_ID ||
        process.env.BLOB_READ_WRITE_TOKEN),
  );
}

async function getBlobBackend(): Promise<MemoryDocumentBackend | null> {
  if (!isVercelBlobConfigured()) return null;
  if (!blobBackendPromise) {
    const storeId =
      process.env.EVE_MEMORY_BLOB_STORE_ID?.trim() ||
      process.env.BLOB_STORE_ID?.trim() ||
      undefined;
    const token =
      process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN?.trim() ||
      process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      undefined;
    blobBackendPromise = import("eve/memory/file/vercel")
      .then(({ vercelBlob }) =>
        vercelBlob({
          prefix: "forging-spoons",
          ...(storeId ? { storeId } : token ? { token } : {}),
        }),
      )
      .catch((err) => {
        console.error("[forging-spoons] Failed to init Vercel Blob backend:", err);
        return null;
      });
  }
  return blobBackendPromise;
}

export function resolveStorageMode(): "vercel-blob" | "local-fs" | "ephemeral-tmp" {
  if (isVercelBlobConfigured()) return "vercel-blob";
  if (process.env.VERCEL) return "ephemeral-tmp";
  return "local-fs";
}

export function resolveForgeRoot(): string {
  if (process.env.FORGING_SPOONS_DIR) {
    return path.resolve(process.env.FORGING_SPOONS_DIR);
  }
  if (process.env.VERCEL) {
    return path.join("/tmp", "forging-spoons");
  }
  return process.cwd();
}

export function resolveRegistryPath(): string {
  return path.join(resolveForgeRoot(), ".forging-spoons", "registry.json");
}

export function resolveSpoonsOutputDir(): string {
  return path.join(resolveForgeRoot(), "spoons");
}

function cloneRegistry(data: SpoonRegistryData): SpoonRegistryData {
  return JSON.parse(JSON.stringify(data)) as SpoonRegistryData;
}

export async function loadRegistry(): Promise<SpoonRegistryData> {
  const blob = await getBlobBackend();
  if (blob) {
    try {
      const doc = await blob.read({
        key: REGISTRY_BLOB_KEY,
        signal: AbortSignal.timeout(8_000),
      });
      if (doc) {
        lastBlobVersion = doc.version;
        const parsed = JSON.parse(doc.content) as SpoonRegistryData;
        if (parsed && parsed.version === 1 && parsed.spoons) {
          memoryRegistry = parsed;
          return cloneRegistry(parsed);
        }
      }
    } catch (err) {
      console.error("[forging-spoons] Blob read failed:", err);
      // Fall through to local/memory cache.
    }
  }

  const filePath = resolveRegistryPath();
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as SpoonRegistryData;
    if (parsed && parsed.version === 1 && parsed.spoons) {
      memoryRegistry = parsed;
      return cloneRegistry(parsed);
    }
  } catch {
    // Fall through to in-memory or default registry.
  }
  if (memoryRegistry) {
    return cloneRegistry(memoryRegistry);
  }
  return cloneRegistry(DEFAULT_REGISTRY);
}

export async function saveRegistry(data: SpoonRegistryData): Promise<void> {
  memoryRegistry = cloneRegistry(data);
  const serialized = JSON.stringify(data, null, 2) + "\n";

  const blob = await getBlobBackend();
  if (blob) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const doc = await blob.write({
          key: REGISTRY_BLOB_KEY,
          content: serialized,
          expectedVersion: lastBlobVersion,
          signal: AbortSignal.timeout(8_000),
        });
        lastBlobVersion = doc.version;
        break;
      } catch (err) {
        if (attempt === 1) {
          console.error("[forging-spoons] Blob write failed after retry:", err);
        }
        try {
          const latest = await blob.read({
            key: REGISTRY_BLOB_KEY,
            signal: AbortSignal.timeout(5_000),
          });
          lastBlobVersion = latest?.version ?? null;
        } catch (readErr) {
          console.error("[forging-spoons] Blob read-on-retry failed:", readErr);
          break;
        }
      }
    }
  }

  const filePath = resolveRegistryPath();
  try {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, serialized, "utf8");
  } catch {
    // On read-only filesystems, keep the Blob/in-memory copy alive.
  }
}

export function buildZodSchemaForTool(tool: SpoonToolSpec): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of tool.inputFields) {
    const base =
      field.type === "number"
        ? z.number()
        : field.type === "boolean"
          ? z.boolean()
          : z.string();
    const described = base.describe(field.description);
    shape[field.name] = field.optional ? described.optional() : described;
  }
  return z.object(shape);
}

export function buildSandboxToolRunnerScript(tool: SpoonToolSpec): string {
  return [
    "const input = JSON.parse(process.env.SPOON_TOOL_INPUT || '{}');",
    "const ctx = { dynamicSpoon: true };",
    "async function execute(input: Record<string, any>, ctx: Record<string, any>) {",
    "  void ctx;",
    tool.implementation
      .trim()
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n"),
    "}",
    "const result = await execute(input, ctx);",
    'console.log("__SPOON_RESULT__" + JSON.stringify(result));',
    "",
  ].join("\n");
}

export async function listSpoons(): Promise<{
  activeSlug: string | null;
  spoons: SpoonRecord[];
}> {
  const registry = await loadRegistry();
  const spoons = Object.values(registry.spoons).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  return { activeSlug: registry.activeSlug, spoons };
}

export async function getSpoon(slug: string): Promise<SpoonRecord | null> {
  const registry = await loadRegistry();
  return registry.spoons[slug] ?? null;
}

export async function getActiveSpoon(): Promise<SpoonRecord | null> {
  const registry = await loadRegistry();
  if (registry.activeSlug && registry.spoons[registry.activeSlug]) {
    return registry.spoons[registry.activeSlug];
  }
  const all = Object.values(registry.spoons).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  return all[0] ?? null;
}

export async function setActiveSpoon(slug: string): Promise<SpoonRecord | null> {
  const registry = await loadRegistry();
  const spoon = registry.spoons[slug];
  if (!spoon) return null;
  registry.activeSlug = slug;
  await saveRegistry(registry);
  return spoon;
}

export async function upsertSpoon(record: SpoonRecord): Promise<SpoonRecord> {
  const registry = await loadRegistry();
  registry.spoons[record.slug] = record;
  registry.activeSlug = record.slug;
  await saveRegistry(registry);
  return record;
}

export async function deleteSpoon(slug: string): Promise<SpoonRecord | null> {
  const registry = await loadRegistry();
  const existing = registry.spoons[slug];
  if (!existing) return null;
  delete registry.spoons[slug];
  if (registry.activeSlug === slug) {
    const remaining = Object.values(registry.spoons).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    registry.activeSlug = remaining[0]?.slug ?? null;
  }
  await saveRegistry(registry);
  return existing;
}

function zodFieldLine(field: SpoonToolSpec["inputFields"][number]): string {
  const base =
    field.type === "number"
      ? "z.number()"
      : field.type === "boolean"
        ? "z.boolean()"
        : "z.string()";
  const opt = field.optional ? ".optional()" : "";
  return `    ${field.name}: ${base}${opt}.describe(${JSON.stringify(field.description)}),`;
}

function renderToolFile(tool: SpoonToolSpec): string {
  const imports = [
    `import { defineTool } from "eve/tools";`,
    ...(tool.requiresApproval ? [`import { always } from "eve/tools/approval";`] : []),
    `import { z } from "zod";`,
  ];

  const schemaBody =
    tool.inputFields.length > 0
      ? `z.object({\n${tool.inputFields.map(zodFieldLine).join("\n")}\n  })`
      : "z.object({})";

  const approvalBlock = tool.requiresApproval
    ? `  approval: {\n    request: always(),\n    prompt: ({ input }) => ${JSON.stringify(
        tool.approvalPrompt ?? `Approve ${tool.name}?`,
      )} + " " + JSON.stringify(input),\n  },\n`
    : "";

  const indentedBody = tool.implementation
    .trim()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");

  return [
    ...imports,
    "",
    "export default defineTool({",
    `  description: ${JSON.stringify(tool.description)},`,
    `  inputSchema: ${schemaBody},`,
    approvalBlock ? approvalBlock.trimEnd() : null,
    "  async execute(input, ctx) {",
    "    void ctx;",
    indentedBody,
    "  },",
    "});",
    "",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

function renderScheduleFile(
  schedule: SpoonBlueprint["schedules"][number],
): string {
  return [
    `import { defineSchedule } from "eve/schedules";`,
    "",
    "export default defineSchedule({",
    `  cron: ${JSON.stringify(schedule.cron)},`,
    ...(schedule.timezone ? [`  timezone: ${JSON.stringify(schedule.timezone)},`] : []),
    `  content: ${JSON.stringify(schedule.prompt)},`,
    "});",
    "",
  ].join("\n");
}

function renderConnectionFile(conn: SpoonConnectionSpec): string {
  const usesConnect =
    conn.authMode === "vercel-connect-user" || conn.authMode === "vercel-connect-app";
  const fnName =
    conn.kind === "mcp" ? "defineMcpClientConnection" : "defineOpenAPIConnection";
  const imports = [
    ...(usesConnect ? [`import { connect } from "@vercel/connect/eve";`] : []),
    `import { ${fnName} } from "eve/connections";`,
    ...(conn.approval !== "never" ? [`import { ${conn.approval} } from "eve/tools/approval";`] : []),
  ];

  const uid = conn.connectorUid?.trim() || conn.name;
  const authLine =
    conn.authMode === "vercel-connect-user"
      ? `  auth: connect({ connector: ${JSON.stringify(uid)}, autoProvision: true }),`
      : conn.authMode === "vercel-connect-app"
        ? `  auth: connect({ connector: ${JSON.stringify(uid)}, principalType: "app", autoProvision: true }),`
        : conn.authMode === "env-bearer" && conn.envVar
          ? `  auth: { principalType: "app", getToken: async () => ({ token: process.env[${JSON.stringify(conn.envVar)}] ?? "" }) },`
          : null;

  return [
    ...imports,
    "",
    `export default ${fnName}({`,
    conn.kind === "mcp"
      ? `  url: ${JSON.stringify(conn.url)},`
      : `  spec: ${JSON.stringify(conn.url)},`,
    ...(conn.kind === "openapi" && conn.baseUrl
      ? [`  baseUrl: ${JSON.stringify(conn.baseUrl)},`]
      : []),
    `  description: ${JSON.stringify(conn.description)},`,
    ...(authLine ? [authLine] : []),
    ...(conn.approval !== "never" ? [`  approval: ${conn.approval}(),`] : []),
    "});",
    "",
  ].join("\n");
}

function renderPhotonChannelFile(): string {
  return [
    `import { defaultPhotonAuth, photonIMessageChannel } from "eve/channels/photon";`,
    "",
    "export default photonIMessageChannel({",
    "  async credentials() {",
    "    const projectId = process.env.IMESSAGE_PROJECT_ID;",
    "    const projectSecret = process.env.IMESSAGE_PROJECT_SECRET;",
    "    if (!projectId || !projectSecret) {",
    '      throw new Error("Set IMESSAGE_PROJECT_ID and IMESSAGE_PROJECT_SECRET or link via Vercel Connect.");',
    "    }",
    "    return { projectId, projectSecret };",
    "  },",
    "  webhookSecret: process.env.IMESSAGE_WEBHOOK_SECRET,",
    "  onTapback(_ctx, tapback) {",
    "    if (!tapback.added) return null;",
    "    const auth = defaultPhotonAuth(tapback);",
    '    if (tapback.tapback === "like") return { auth, answer: "approve" };',
    '    if (tapback.tapback === "dislike") return { auth, answer: "deny" };',
    "    return { auth };",
    "  },",
    "});",
    "",
  ].join("\n");
}

function renderSmokeEvalFile(blueprint: SpoonBlueprint): string {
  const checks =
    blueprint.evals.length > 0
      ? blueprint.evals
      : [
          {
            name: "responds clearly to primary mission",
            prompt: `Briefly explain what ${blueprint.name} does and what tools you have.`,
          },
        ];

  const first = checks[0]!;
  const assertions: string[] = ["    t.succeeded();"];
  if (first.expectedTool) {
    assertions.push(`    t.calledTool(${JSON.stringify(first.expectedTool)});`);
  }
  if (first.expectedSubstring) {
    assertions.push(
      `    t.check(turn.reply ?? "", includes(${JSON.stringify(first.expectedSubstring)}));`,
    );
  }

  return [
    `import { defineEval } from "eve/evals";`,
    `import { includes } from "eve/evals/expect";`,
    "",
    "export default defineEval({",
    `  description: ${JSON.stringify(first.name)},`,
    "  async test(t) {",
    `    const turn = await t.send(${JSON.stringify(first.prompt)});`,
    ...assertions,
    "    void includes;",
    "  },",
    "});",
    "",
  ].join("\n");
}

export function renderSpoonProject(blueprint: SpoonBlueprint): SpoonFile[] {
  const files: SpoonFile[] = [];

  const pkg = {
    name: blueprint.slug,
    version: "0.1.0",
    description: blueprint.tagline,
    type: "module",
    imports: {
      "#*": "./agent/*",
      "#evals/*": "./evals/*",
    },
    scripts: {
      build: "eve build",
      deploy: "eve deploy",
      dev: "eve dev",
      eval: "eve eval",
      start: "eve start",
      typecheck: "tsc",
    },
    dependencies: {
      "@vercel/connect": "^2.9.2",
      ai: "^7.0.172",
      eve: "^1.9.0",
      zod: "^4.6.7",
    },
    devDependencies: {
      "@types/node": "26.x",
      typescript: "^7.0.2",
    },
    engines: {
      node: "26.x",
    },
  };

  files.push({
    path: "package.json",
    content: JSON.stringify(pkg, null, 2) + "\n",
  });

  files.push({
    path: "tsconfig.json",
    content:
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "esnext",
            moduleResolution: "bundler",
            types: ["node"],
            strict: true,
            esModuleInterop: true,
            skipLibCheck: true,
            noEmit: true,
          },
          include: ["agent/**/*.ts", "evals/**/*.ts"],
        },
        null,
        2,
      ) + "\n",
  });

  files.push({
    path: "agent/agent.ts",
    content: [
      `import { defineAgent } from "eve";`,
      "",
      "export default defineAgent({",
      `  model: ${JSON.stringify(blueprint.model)},`,
      `  reasoning: ${JSON.stringify(blueprint.reasoning)},`,
      "});",
      "",
    ].join("\n"),
  });

  files.push({
    path: "agent/instructions.md",
    content: `# ${blueprint.name}\n\n${blueprint.tagline}\n\n${blueprint.instructions.trim()}\n`,
  });

  files.push({
    path: "agent/channels/eve.ts",
    content: [
      `import { eveChannel } from "eve/channels/eve";`,
      `import { localDev, vercelOidc } from "eve/channels/auth";`,
      "",
      "export default eveChannel({",
      "  auth: [vercelOidc(), localDev()],",
      "});",
      "",
    ].join("\n"),
  });

  if (blueprint.includePhoton) {
    files.push({
      path: "agent/channels/photon.ts",
      content: renderPhotonChannelFile(),
    });
    files.push({
      path: "agent/tools/tapback.ts",
      content: [
        `import photon from "../channels/photon";`,
        "",
        "export default photon.tapbackTool();",
        "",
      ].join("\n"),
    });
  }

  for (const tool of blueprint.tools) {
    files.push({
      path: `agent/tools/${tool.name}.ts`,
      content: renderToolFile(tool),
    });
  }

  for (const conn of blueprint.connections ?? []) {
    files.push({
      path: `agent/connections/${conn.name}.ts`,
      content: renderConnectionFile(conn),
    });
  }

  for (const skill of blueprint.skills) {
    files.push({
      path: `agent/skills/${skill.name}/SKILL.md`,
      content: [
        "---",
        `name: ${skill.name}`,
        `description: ${skill.description}`,
        "---",
        "",
        skill.body.trim(),
        "",
      ].join("\n"),
    });
  }

  for (const schedule of blueprint.schedules) {
    files.push({
      path: `agent/schedules/${schedule.name}.ts`,
      content: renderScheduleFile(schedule),
    });
  }

  files.push({
    path: "evals/evals.config.ts",
    content: [
      `import { defineEvalConfig } from "eve/evals";`,
      "",
      "export default defineEvalConfig({});",
      "",
    ].join("\n"),
  });

  files.push({
    path: "evals/smoke.eval.ts",
    content: renderSmokeEvalFile(blueprint),
  });

  files.push({
    path: "README.md",
    content: [
      `# ${blueprint.name}`,
      "",
      `> ${blueprint.tagline}`,
      "",
      "Forged with **Forging Spoons** for the Vercel `eve` framework.",
      "",
      "## Quick Start",
      "",
      "```bash",
      "npm install",
      "npx eve dev",
      "```",
      "",
      "## Deploy to Vercel",
      "",
      "```bash",
      "npx eve link",
      "npx eve deploy",
      "```",
      "",
      blueprint.includePhoton
        ? "## Photon iMessage\n\nRun `npx eve add channel/photon-imessage` or set `IMESSAGE_PROJECT_ID`, `IMESSAGE_PROJECT_SECRET`, and `IMESSAGE_WEBHOOK_SECRET`.\n"
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
  });

  return files;
}

export function validateSpoonFiles(
  blueprint: SpoonBlueprint,
  files: SpoonFile[],
): SpoonVerificationCheck[] {
  const checks: SpoonVerificationCheck[] = [];
  const byPath = new Map(files.map((f) => [f.path, f.content]));

  const agentTs = byPath.get("agent/agent.ts") ?? "";
  checks.push({
    name: "agent.ts exports defineAgent",
    passed:
      agentTs.includes("defineAgent(") && agentTs.includes("export default"),
    detail: agentTs.includes("defineAgent(")
      ? `Model ${blueprint.model} (${blueprint.reasoning})`
      : "Missing export default defineAgent(...)",
  });

  const instructions = byPath.get("agent/instructions.md") ?? "";
  checks.push({
    name: "instructions.md present & substantive",
    passed: instructions.trim().length >= 30,
    detail: `${instructions.trim().length} chars`,
  });

  const eveChannel = byPath.get("agent/channels/eve.ts") ?? "";
  checks.push({
    name: "eve.ts route auth configured",
    passed:
      eveChannel.includes("eveChannel(") &&
      eveChannel.includes("vercelOidc()") &&
      eveChannel.includes("localDev()"),
    detail: "vercelOidc() + localDev() fail-closed policy",
  });

  const toolFiles = files.filter(
    (f) => f.path.startsWith("agent/tools/") && f.path.endsWith(".ts"),
  );
  const badTools = toolFiles.filter(
    (f) =>
      !f.content.includes("defineTool(") && !f.content.includes("tapbackTool("),
  );
  checks.push({
    name: "typed tools follow eve contract",
    passed: badTools.length === 0,
    detail:
      badTools.length === 0
        ? `${toolFiles.length} tool(s) verified`
        : `Invalid tools: ${badTools.map((f) => f.path).join(", ")}`,
  });

  const evalFile = byPath.get("evals/smoke.eval.ts") ?? "";
  checks.push({
    name: "smoke eval suite generated",
    passed: evalFile.includes("defineEval("),
    detail: evalFile.includes("defineEval(")
      ? `${Math.max(1, blueprint.evals.length)} eval case(s)`
      : "Missing evals/smoke.eval.ts",
  });

  const secretLeak = files.some((f) =>
    /(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|xoxb-[a-zA-Z0-9-]{20,})/.test(
      f.content,
    ),
  );
  checks.push({
    name: "no hardcoded secrets",
    passed: !secretLeak,
    detail: secretLeak
      ? "Potential secret literal detected in generated file"
      : "Clean — credentials loaded via env / Vercel OIDC",
  });

  return checks;
}

export async function materializeSpoonToDisk(
  record: SpoonRecord,
): Promise<string> {
  const targetDir = path.join(resolveSpoonsOutputDir(), record.slug);
  for (const file of record.files) {
    const abs = path.join(targetDir, file.path);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, file.content, "utf8");
  }
  return targetDir;
}
