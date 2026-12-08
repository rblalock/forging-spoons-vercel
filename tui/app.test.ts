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
  mergeRemoteRuns,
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

test("Forging Spoons TUI drills Agents -> Sessions/Runs -> Trace & Logs, targets agents, and locks HITL", () => {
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
    columns: 112,
    rows: 32,
    fps: 60,
    theme: FORGE_THEME,
    mouse: true,
    view: (frame) => renderStudio(frame, state, cb),
    keys: (key) => handleStudioKey(key, state, cb),
  });

  // 1. Clean Chat view
  const chatScreen = app.screen().join("\n");
  assert.ok(chatScreen.includes("forging spoons"));
  assert.ok(chatScreen.includes("builder"));

  // Typing & submitting in Chat
  app.type("Build a weather agent");
  app.press("enter");
  assert.deepEqual(sent, ["Build a weather agent"]);

  // 2. Tab -> Agents view shows Sessions & Runs list scoped strictly to the highlighted agent
  app.press("tab");
  app.advance(20);
  assert.equal(state.tab, "agents");
  const level1 = app.screen().join("\n");
  assert.ok(level1.includes("sessions & runs"));
  assert.ok(level1.includes("What AI launches are trending"));
  assert.ok(!level1.includes("← sessions /"));

  // Highlighting builder shows 0 runs (does NOT leak hn-launch-scout's runs)
  app.press("up");
  app.advance(20);
  assert.equal(state.inspectedAgent, "builder");
  const builderRunsScreen = app.screen().join("\n");
  assert.ok(builderRunsScreen.includes("0 runs"));
  assert.ok(!builderRunsScreen.includes("What AI launches are trending"));

  // Move back down to hn-launch-scout before drilling into runs
  app.press("down");
  app.advance(20);
  assert.equal(state.inspectedAgent, "hn-launch-scout");

  // 3. Right arrow moves into Runs list, Enter drills down into single-run Trace & Logs (Level 2)
  app.press("right");
  app.advance(20);
  assert.equal(state.agentsPane, "runs");
  app.press("enter");
  app.advance(20);
  assert.equal(state.agentsPane, "detail");
  assert.equal(state.drilledRunId, "demo_run_2");
  const level2 = app.screen().join("\n");
  assert.ok(level2.includes("← sessions /"));
  assert.ok(level2.includes("trace"));
  assert.ok(level2.includes("logs"));
  assert.ok(level2.includes("spoon_runner"));

  // Enter inside Level 2 opens full scrollable Span Inspector modal, Esc closes it
  app.press("enter");
  app.advance(20);
  assert.equal(state.spanModalOpen, true);
  const modalScreen = app.screen().join("\n");
  assert.ok(modalScreen.includes("OUTPUT"));
  assert.ok(modalScreen.includes("↑↓ / wheel scroll · esc close"));
  app.press("escape");
  app.advance(20);
  assert.equal(state.spanModalOpen, false);

  // 4. Esc backs out to runs, Esc again returns to agents list, Enter targets hn-launch-scout in Chat
  app.press("escape");
  app.advance(20);
  assert.equal(state.drilledRunId, null);
  assert.equal(state.agentsPane, "runs");
  app.press("escape");
  app.advance(20);
  assert.equal(state.agentsPane, "agents");
  app.press("enter");
  app.advance(20);
  assert.equal(state.tab, "chat");
  assert.equal(state.chatTarget, "hn-launch-scout");
  assert.deepEqual(targeted, ["hn-launch-scout"]);

  // Per-agent transcript isolation: hn-launch-scout has its own chat, separate from builder
  const scoutChat = app.screen().join("\n");
  assert.ok(scoutChat.includes("Connected to hn-launch-scout"));
  assert.ok(!scoutChat.includes("Describe an agent to build"));
  assert.ok(scoutChat.includes("ctrl+t switch agent"));

  // Quick agent cycling directly from Chat via Ctrl+T (forward) and Ctrl+P (backward)
  app.press("ctrl+t");
  app.advance(20);
  assert.equal(state.tab, "chat");
  assert.equal(state.chatTarget, null);
  app.press("ctrl+t");
  app.advance(20);
  assert.equal(state.chatTarget, "hn-launch-scout");
  app.press("ctrl+p");
  app.advance(20);
  assert.equal(state.chatTarget, null);
  app.press("ctrl+p");
  app.advance(20);
  assert.equal(state.chatTarget, "hn-launch-scout");

  // Normal background cell uses terminal default (no opaque black box behind text)
  assert.equal(app.cell(0, 0).bg, "default");

  // 5. HITL Approval Dialog blocks external MCP agent while human approves via Enter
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

  const agent = createAgent(app, {
    allow: (action) =>
      action.component !== "dialog" &&
      action.ref !== "hitl-approval" &&
      action.ref !== "approval-options",
  });
  const denied = agent.act({
    steps: [{ ref: "approval-options", action: "choose", args: ["approve"] }],
  });
  assert.ok(denied.error);
  assert.equal(approvals.length, 0);

  app.press("enter");
  assert.deepEqual(approvals, [{ id: "req_ship_1", decision: "approve" }]);
  assert.equal(state.pendingApproval, null);

  // 6. Cross-channel iMessage run merge & OAuth sign-in dialog
  mergeRemoteRuns(state, [
    {
      id: "imsg_run_99",
      sessionId: "sess_imsg_99",
      agent: "hn-launch-scout",
      channel: "iMessage",
      prompt: "Check top AI launches from phone",
      startedAtMs: Date.now() + 1000,
      startedAtClock: "19:55:00",
      endedAtMs: Date.now() + 2400,
      status: "completed",
      tokensIn: 120,
      tokensOut: 80,
      spans: [
        {
          id: "turn_imsg_99",
          name: "hn-launch-scout.turn",
          kind: "turn",
          startMs: 0,
          endMs: 1400,
          status: "completed",
          detail: "iMessage · Check top AI launches from phone",
        },
      ],
      logs: [{ at: "19:55:01", level: "info", event: "turn.settled", text: "completed" }],
    },
  ]);
  assert.ok(state.runs.some((r) => r.id === "imsg_run_99" && r.channel === "iMessage"));

  applyStreamEvent(state, {
    type: "interaction.opened",
    at: new Date().toISOString(),
    line: 5,
    data: {
      interactionId: "signin_linear_1",
      request: {
        kind: "sign-in",
        signIn: {
          displayName: "Linear",
          url: "https://connect.vercel.com/oauth/linear-demo",
          userCode: "ABCD-1234",
        },
      },
    },
  });
  app.advance(20);
  const signInScreen = app.screen().join("\n");
  assert.ok(signInScreen.includes("Sign-in required"));
  assert.ok(signInScreen.includes("https://connect.vercel.com/oauth/linear-demo"));
  assert.ok(signInScreen.includes("ABCD-1234"));
  applyStreamEvent(state, {
    type: "interaction.settled",
    at: new Date().toISOString(),
    line: 6,
    data: { interactionId: "signin_linear_1", outcome: "accepted" },
  });
  app.advance(20);
  assert.equal(state.pendingApproval, null);
});

test("Spoon blueprint renders dynamic Vercel Connect MCP connection files", () => {
  const blueprint = SpoonBlueprintSchema.parse({
    slug: "linear-triage",
    name: "Linear Triage",
    tagline: "Triages incoming Linear issues and drafts crisp summaries.",
    instructions: "Use the linear connection tools to inspect and summarize issues.",
    connections: [
      {
        name: "linear",
        kind: "mcp",
        description: "Linear workspace MCP server",
        url: "https://mcp.linear.app/mcp",
        authMode: "vercel-connect-user",
        connectorUid: "linear/linear-triage",
        approval: "once",
      },
    ],
  });
  const files = renderSpoonProject(blueprint);
  const connFile = files.find((f) => f.path === "agent/connections/linear.ts");
  assert.ok(connFile);
  assert.ok(connFile.content.includes('connect({ connector: "linear/linear-triage", autoProvision: true })'));
  assert.ok(connFile.content.includes("defineMcpClientConnection"));
});
