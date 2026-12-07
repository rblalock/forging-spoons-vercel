import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp } from "tui";
import { createAgent } from "tui/agent";
import { renderSpoonProject, SpoonBlueprintSchema, validateSpoonFiles } from "../agent/lib/spoons.ts";
import { createDemoSpoons, parseNdjsonLine } from "./protocol.ts";
import {
  applyStreamEvent,
  createStudioState,
  FORGE_THEME,
  handleStudioKey,
  renderStudio,
} from "./studio.ts";

test("Spoon blueprint renders and passes eve contract validation", () => {
  const blueprint = SpoonBlueprintSchema.parse({
    slug: "site-pinger",
    name: "Site Pinger",
    tagline: "Checks HTTP uptime and latency for any public URL.",
    model: "openai/gpt-6-luna-fast",
    reasoning: "medium",
    instructions: "Check website health using check_url and summarize status codes clearly.",
    includePhoton: true,
    tools: [
      {
        name: "check_url",
        description: "Fetch a URL and return HTTP status and latency.",
        requiresApproval: false,
        inputFields: [{ name: "url", type: "string", description: "Public HTTPS URL", optional: false }],
        implementation:
          'const t0 = Date.now(); const res = await fetch(input.url); return { ok: res.ok, status: res.status, latencyMs: Date.now() - t0 };',
      },
    ],
    schedules: [
      { name: "hourly_ping", cron: "0 * * * *", prompt: "Check https://eve.dev and alert if non-200." },
    ],
    evals: [{ name: "calls check_url", prompt: "Check https://eve.dev", expectedTool: "check_url" }],
  });

  const files = renderSpoonProject(blueprint);
  const paths = files.map((f) => f.path);
  assert.ok(paths.includes("agent/agent.ts"));
  assert.ok(paths.includes("agent/instructions.md"));
  assert.ok(paths.includes("agent/channels/eve.ts"));
  assert.ok(paths.includes("agent/channels/photon.ts"));
  assert.ok(paths.includes("agent/tools/tapback.ts"));
  assert.ok(paths.includes("agent/tools/check_url.ts"));
  assert.ok(paths.includes("agent/schedules/hourly_ping.ts"));
  assert.ok(paths.includes("evals/smoke.eval.ts"));

  const checks = validateSpoonFiles(blueprint, files);
  assert.ok(checks.length >= 6);
  for (const check of checks) {
    assert.equal(check.passed, true, `Expected check "${check.name}" to pass: ${check.detail}`);
  }
});

test("eve v27 NDJSON parser handles facts, progress deltas, and controls", () => {
  const deltaLine = parseNdjsonLine(
    JSON.stringify({
      progress: {
        type: "content.delta",
        scope: { turnId: "t1" },
        data: { partId: "p1", delta: "Forging " },
      },
    }),
    0,
  );
  assert.equal(deltaLine.advanceCursor, true);
  assert.equal(deltaLine.events.length, 1);
  assert.equal(deltaLine.events[0]?.type, "content.delta");

  const factsLine = parseNdjsonLine(
    JSON.stringify({
      at: "2026-12-07T21:00:00.000Z",
      facts: [
        {
          type: "call.requested",
          data: { callId: "c1", capability: { kind: "tool", name: "forge_spoon" }, input: { slug: "demo" } },
        },
        { type: "call.settled", data: { callId: "c1", outcome: "completed", output: { ok: true } } },
      ],
    }),
    1,
  );
  assert.equal(factsLine.events.length, 2);
  assert.equal(factsLine.events[0]?.type, "call.requested");
  assert.equal(factsLine.events[1]?.type, "call.settled");

  const heartbeat = parseNdjsonLine(JSON.stringify({ $eve: "heartbeat" }), 2);
  assert.equal(heartbeat.control, "heartbeat");
  assert.equal(heartbeat.advanceCursor, false);
});

test("Forging Spoons TUI switches views with Tab, targets agents, shows trace & logs, and locks HITL approvals", () => {
  const sent: string[] = [];
  const approvals: Array<{ id: string; decision: string }> = [];
  const targeted: Array<string | null> = [];

  const state = createStudioState({
    baseUrl: "http://127.0.0.1:2000",
    demo: true,
    initialSpoons: createDemoSpoons(),
  });

  const cb = {
    onSend: (p: string) => sent.push(p),
    onApprove: (id: string, decision: "approve" | "deny") => approvals.push({ id, decision }),
    onTargetAgent: (slug: string | null) => {
      state.chatTarget = slug;
      targeted.push(slug);
    },
    onRefresh: () => {},
    onNewSession: () => {},
    onQuit: () => {},
  };

  const app = createTestApp({
    columns: 110,
    rows: 32,
    fps: 60,
    theme: FORGE_THEME,
    mouse: true,
    view: (frame) => renderStudio(frame, state, cb),
    keys: (key) => handleStudioKey(key, state, cb),
  });

  // Clean Chat view renders without slop
  const chatScreen = app.screen().join("\n");
  assert.ok(chatScreen.includes("forging spoons"));
  assert.ok(chatScreen.includes("builder"));
  assert.ok(!chatScreen.includes("ANVIL"));
  assert.ok(!chatScreen.includes("BLACKSMITH"));

  // Typing & submitting in Chat sends prompt
  app.type("Build a weather agent");
  app.press("enter");
  assert.deepEqual(sent, ["Build a weather agent"]);

  // Single Tab switches to Agents view showing trace timeline + logs
  app.press("tab");
  app.advance(20);
  assert.equal(state.tab, "agents");
  const agentsScreen = app.screen().join("\n");
  assert.ok(agentsScreen.includes("hn-launch-scout"));
  assert.ok(agentsScreen.includes("trace"));
  assert.ok(agentsScreen.includes("logs"));
  assert.ok(agentsScreen.includes("forge_spoon"));

  // Enter on hn-launch-scout targets it and switches back to Chat
  app.press("enter");
  app.advance(20);
  assert.equal(state.tab, "chat");
  assert.equal(state.chatTarget, "hn-launch-scout");
  assert.deepEqual(targeted, ["hn-launch-scout"]);
  const targetedChat = app.screen().join("\n");
  assert.ok(targetedChat.includes("hn-launch-scout ›"));

  // Simulate HITL approval opening from eve stream
  applyStreamEvent(state, {
    type: "interaction.opened",
    at: new Date().toISOString(),
    line: 4,
    data: {
      interactionId: "req_ship_1",
      request: {
        kind: "approval",
        toolName: "ship_spoon",
        prompt: 'Activate Spoon "hn-launch-scout" live?',
      },
    },
  });
  app.advance(20);

  const dialogScreen = app.screen().join("\n");
  assert.ok(dialogScreen.includes("Approval required"));
  assert.ok(dialogScreen.includes("Approve"));

  // External MCP agent is blocked from bypassing HITL approval
  const agent = createAgent(app, {
    allow: (action) =>
      action.component !== "dialog" &&
      action.ref !== "hitl-approval" &&
      action.ref !== "approval-options",
  });
  const snap = agent.snapshot();
  assert.ok(snap.screen.join("\n").includes("Approval required"));
  const denied = agent.act({
    steps: [{ ref: "approval-options", action: "choose", args: ["approve"] }],
  });
  assert.ok(denied.error);
  assert.equal(approvals.length, 0);

  // Human approves via Enter
  app.press("enter");
  assert.deepEqual(approvals, [{ id: "req_ship_1", decision: "approve" }]);
  assert.equal(state.pendingApproval, null);
});
