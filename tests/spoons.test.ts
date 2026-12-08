import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  deleteSpoon,
  getActiveSpoon,
  getSpoon,
  listSpoons,
  renderSpoonProject,
  RESERVED_SPOON_SLUGS,
  setActiveSpoon,
  SpoonBlueprintSchema,
  SpoonConnectionSpecSchema,
  upsertSpoon,
  validateSpoonFiles,
} from "../agent/lib/spoons.ts";

test("SpoonBlueprintSchema rejects reserved and malformed slugs", () => {
  for (const bad of ["builder", "forging-spoons", "spoon-runner", "peer-spoon", "A", "Bad_Slug", "has spaces", "🔥emoji"]) {
    const res = SpoonBlueprintSchema.safeParse({
      slug: bad,
      name: "Test Agent",
      tagline: "Valid test tagline",
      instructions: "A clear, concise set of instructions for testing edge cases.",
    });
    assert.equal(res.success, false, `Expected slug "${bad}" to be rejected`);
  }
  assert.ok(RESERVED_SPOON_SLUGS.has("builder"));
});

test("SpoonConnectionSpecSchema validates URLs and auth modes", () => {
  const valid = SpoonConnectionSpecSchema.safeParse({
    name: "todoist",
    kind: "mcp",
    description: "Manage Todoist tasks and projects",
    url: "https://ai.todoist.net/mcp",
    authMode: "vercel-connect-user",
    connectorUid: "todoist",
    approval: "once",
  });
  assert.equal(valid.success, true);

  const badUrl = SpoonConnectionSpecSchema.safeParse({
    name: "broken",
    kind: "mcp",
    description: "Invalid endpoint URL",
    url: "not-a-url",
    authMode: "none",
  });
  assert.equal(badUrl.success, false);
});

test("renderSpoonProject + validateSpoonFiles passes for a complete blueprint", () => {
  const blueprint = SpoonBlueprintSchema.parse({
    slug: "edge-case-scout",
    name: "Edge Case Scout",
    tagline: "Monitors releases and hands off summaries",
    model: "openai/gpt-6-luna-fast",
    instructions: "Monitor new releases concisely and summarize key breaking changes.",
    tools: [
      {
        name: "fetch_status",
        description: "Fetch a public status JSON payload",
        inputFields: [
          { name: "service", type: "string", description: "Service name", optional: false },
        ],
        implementation: `return { ok: true, service: input.service };`,
      },
    ],
    connections: [
      {
        name: "todoist",
        kind: "mcp",
        description: "Todoist MCP server",
        url: "https://ai.todoist.net/mcp",
        authMode: "vercel-connect-user",
        connectorUid: "todoist",
        approval: "once",
      },
    ],
    skills: [
      {
        name: "release-triage",
        description: "Triage release notes cleanly",
        body: "Always highlight breaking changes first in 3 bullets max.",
      },
    ],
    schedules: [
      {
        name: "hourly_check",
        cron: "0 * * * *",
        prompt: "Check for new releases and stay silent if none.",
      },
    ],
  });

  const files = renderSpoonProject(blueprint);
  const checks = validateSpoonFiles(blueprint, files);
  assert.ok(checks.length >= 4, "Expected at least 4 static validation checks");
  for (const check of checks) {
    assert.equal(check.passed, true, `Check "${check.name}" failed: ${check.detail}`);
  }
});

test("Spoon registry CRUD round-trip isolates state in FORGING_SPOONS_DIR", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "forging-spoons-test-"));
  const prevDir = process.env.FORGING_SPOONS_DIR;
  process.env.FORGING_SPOONS_DIR = tmpDir;

  try {
    const blueprint = SpoonBlueprintSchema.parse({
      slug: "crud-smoke-agent",
      name: "CRUD Smoke Agent",
      tagline: "Verifies registry persistence round-trip",
      instructions: "Answer smoke test prompts concisely and return structured summaries.",
    });
    const files = renderSpoonProject(blueprint);
    const now = new Date().toISOString();

    await upsertSpoon({
      slug: blueprint.slug,
      name: blueprint.name,
      tagline: blueprint.tagline,
      status: "live",
      createdAt: now,
      updatedAt: now,
      blueprint,
      files,
    });

    const fetched = await getSpoon("crud-smoke-agent");
    assert.equal(fetched?.slug, "crud-smoke-agent");
    assert.equal(fetched?.status, "live");

    await setActiveSpoon("crud-smoke-agent");
    const active = await getActiveSpoon();
    assert.equal(active?.slug, "crud-smoke-agent");

    const listed = await listSpoons();
    assert.equal(listed.spoons.length, 1);

    const deleted = await deleteSpoon("crud-smoke-agent");
    assert.equal(deleted?.slug, "crud-smoke-agent");

    const afterDelete = await getSpoon("crud-smoke-agent");
    assert.equal(afterDelete, null);
  } finally {
    if (prevDir === undefined) delete process.env.FORGING_SPOONS_DIR;
    else process.env.FORGING_SPOONS_DIR = prevDir;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
