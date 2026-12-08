import { readFileSync } from "node:fs";
import path from "node:path";
import { runApp } from "tui";
import { agentServer } from "tui/agent";
import { createDemoSpoons, ForgeHttpClient } from "./protocol.ts";
import {
  agentKey,
  applyStreamEvent,
  createStudioState,
  FORGE_THEME,
  getConversation,
  handleStudioKey,
  mergeRemoteRuns,
  renderStudio,
  setToast,
} from "./studio.ts";

function readDotEnvLocal(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const raw = readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
  } catch {
    // .env.local not present — fine.
  }
  return out;
}

function resolveLinkedVercelUrl(): string | undefined {
  try {
    const raw = readFileSync(path.join(process.cwd(), ".vercel", "project.json"), "utf8");
    const parsed = JSON.parse(raw) as { projectName?: string };
    if (parsed.projectName) {
      return `https://${parsed.projectName}.vercel.app`;
    }
  } catch {
    // .vercel/project.json not present.
  }
  return undefined;
}

function printHelp(): void {
  console.log(`Forging Spoons — Native Terminal Studio (tui-sdk)

Usage:
  forging-spoons [options]
  forging-spoons mcp          Run as an MCP server for external AI agents

Options:
  --prod                      Connect to your linked Vercel production URL (.vercel/project.json + .env.local)
  --demo                      Launch offline demo mode with sample forged Spoons and trace waterfalls
  --url <url>                 Connect to a specific eve server URL (default: http://127.0.0.1:2000)
  --token <token>             Bearer / VERCEL_OIDC_TOKEN override
  --bypass <token>            Vercel Deployment Protection bypass token
  -h, --help                  Show this help message and exit

Shortcuts inside the studio:
  tab                         Switch between Chat and Agents tabs
  ctrl+t / ctrl+p             Cycle target agent in Chat
  enter / i                   Inspect full trace span details
  d                           Delete selected forged Spoon (with confirmation)
  ctrl+c                      Quit`);
}

function parseArgs(argv: string[]): {
  baseUrl: string;
  token?: string;
  bypassToken?: string;
  demo: boolean;
} {
  if (argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    process.exit(0);
  }

  const dotEnv = readDotEnvLocal();
  let prod = false;
  let explicitUrl: string | undefined;
  let token =
    process.env.VERCEL_OIDC_TOKEN ??
    process.env.EVE_BEARER_TOKEN ??
    dotEnv.VERCEL_OIDC_TOKEN ??
    dotEnv.EVE_BEARER_TOKEN;
  let bypassToken = process.env.VERCEL_PROTECTION_BYPASS ?? dotEnv.VERCEL_PROTECTION_BYPASS;
  let demo = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--url" && argv[i + 1]) {
      explicitUrl = argv[++i]!;
    } else if (arg === "--token" && argv[i + 1]) {
      token = argv[++i]!;
    } else if (arg === "--bypass" && argv[i + 1]) {
      bypassToken = argv[++i]!;
    } else if (arg === "--prod") {
      prod = true;
    } else if (arg === "--demo") {
      demo = true;
    }
  }

  let baseUrl: string;
  if (explicitUrl) {
    baseUrl = explicitUrl;
  } else if (prod) {
    const resolved =
      process.env.FORGING_SPOONS_PROD_URL ??
      dotEnv.FORGING_SPOONS_PROD_URL ??
      resolveLinkedVercelUrl();
    if (!resolved) {
      console.error(
        "Error: --prod could not find a linked Vercel project (.vercel/project.json) or FORGING_SPOONS_PROD_URL.\n" +
          "Run `npx eve link` (or `vercel link`), or pass `--url https://<your-project>.vercel.app`.",
      );
      process.exit(1);
    }
    baseUrl = resolved;
  } else {
    baseUrl = process.env.EVE_URL ?? "http://127.0.0.1:2000";
  }

  return { baseUrl, token, bypassToken, demo };
}

const config = parseArgs(process.argv.slice(2));
const client = new ForgeHttpClient({
  baseUrl: config.baseUrl,
  token: config.token,
  bypassToken: config.bypassToken,
});

const state = createStudioState({
  baseUrl: config.baseUrl,
  demo: config.demo,
  initialSpoons: config.demo ? createDemoSpoons() : [],
});

const streamAborts = new Map<string, AbortController>();
let appHandle: ReturnType<typeof runApp> | null = null;

function redraw(): void {
  appHandle?.redraw();
}

async function refreshForgeData(): Promise<void> {
  if (config.demo) return;
  try {
    const [status, roster, runsRes] = await Promise.all([
      client.forgeStatus(),
      client.listSpoons(),
      client.listRuns(40).catch(() => ({ runs: [] })),
    ]);
    state.status = status;
    state.spoons = roster.spoons;
    mergeRemoteRuns(state, runsRes.runs);
    state.connection = "connected";
    state.connectionDetail = config.baseUrl;
  } catch (err) {
    state.connection = "error";
    const msg = err instanceof Error ? err.message : String(err);
    state.connectionDetail = msg.includes("401")
      ? `${msg} — refresh VERCEL_OIDC_TOKEN with \`vercel env pull .env.local\``
      : msg;
  }
  redraw();
}

async function deleteForgedAgent(slug: string): Promise<void> {
  if (config.demo) {
    state.spoons = state.spoons.filter((s) => s.slug !== slug);
    if (state.chatTarget === slug) state.chatTarget = null;
    if (state.inspectedAgent === slug) state.inspectedAgent = "builder";
    setToast(state, `Deleted ${slug} (demo)`);
    redraw();
    return;
  }
  try {
    await client.deleteSpoon(slug);
    if (state.chatTarget === slug) state.chatTarget = null;
    if (state.inspectedAgent === slug) state.inspectedAgent = "builder";
    setToast(state, `Deleted ${slug}`);
    await refreshForgeData();
  } catch (err) {
    setToast(state, `Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    redraw();
  }
}

function attachStream(key: string, sessionId: string): void {
  streamAborts.get(key)?.abort();
  const controller = new AbortController();
  streamAborts.set(key, controller);

  void client
    .streamSession(
      sessionId,
      (event) => {
        applyStreamEvent(
          state,
          event,
          () => {
            void refreshForgeData();
          },
          key,
        );
        redraw();
      },
      controller.signal,
    )
    .catch((err) => {
      if (controller.signal.aborted) return;
      const convo = getConversation(state, key);
      convo.busy = false;
      convo.runningTool = null;
      convo.messages.push({
        id: `err_${Date.now()}`,
        role: "error",
        sender: "error",
        at: Date.now(),
        body: `Stream error: ${err instanceof Error ? err.message : String(err)}`,
      });
      redraw();
    });
}

async function setChatTarget(slug: string | null): Promise<void> {
  state.chatTarget = slug;
  getConversation(state, agentKey(slug));
  setToast(state, slug ? `Now chatting with ${slug}` : "Now chatting with builder");
  redraw();

  if (!slug || config.demo) return;
  try {
    await client.activateSpoon(slug);
    await refreshForgeData();
  } catch (err) {
    setToast(state, `Could not activate ${slug}: ${err instanceof Error ? err.message : String(err)}`);
    redraw();
  }
}

async function sendPrompt(raw: string): Promise<void> {
  const prompt = raw.trim();
  if (!prompt) return;

  if (prompt === "/quit" || prompt === "/exit") {
    shutdown();
    return;
  }
  if (prompt === "/refresh") {
    setToast(state, "Refreshed");
    await refreshForgeData();
    return;
  }
  if (prompt === "/agents") {
    state.tab = "agents";
    redraw();
    return;
  }
  if (prompt === "/builder") {
    await setChatTarget(null);
    return;
  }
  if (prompt.startsWith("/use ")) {
    const slug = prompt.slice(5).trim();
    if (slug) await setChatTarget(slug);
    return;
  }
  if (prompt === "/new") {
    startNewSession();
    return;
  }

  const key = agentKey(state.chatTarget);
  const convo = getConversation(state, key);

  if (prompt === "/help") {
    convo.messages.push({
      id: `help_${Date.now()}`,
      role: "agent",
      sender: key,
      at: Date.now(),
      body: "`tab` switch Chat/Agents · `ctrl+t` / `ctrl+p` cycle agents in Chat · `/use <slug>` talk to an agent · `/builder` return to builder · `/new` fresh session · `/refresh` sync · `/quit` exit",
    });
    redraw();
    return;
  }

  convo.lastPrompt = prompt;
  convo.messages.push({
    id: `you_${Date.now()}`,
    role: "you",
    sender: "you",
    at: Date.now(),
    body: prompt,
  });
  convo.busy = true;
  convo.busySince = Date.now();
  convo.runningTool = null;
  redraw();

  if (config.demo) {
    convo.busy = false;
    convo.messages.push({
      id: `demo_${Date.now()}`,
      role: "agent",
      sender: key,
      at: Date.now(),
      body: "Running in `--demo` mode. Start the server with `npm run dev:server` and launch `./dist/forging-spoons` to run live.",
    });
    redraw();
    return;
  }

  const outbound = state.chatTarget
    ? `Target forged Spoon: "${state.chatTarget}". If the user is asking to modify this Spoon's instructions, filters, connections, or tool code, call update_spoon({ slug: "${state.chatTarget}", ... }) directly (do not use edit_file). Otherwise call call_spoon({ slug: "${state.chatTarget}", message: ... }) so it runs on its own declared model and answer concisely (no [slug] prefix needed in TUI):\n\n${prompt}`
    : prompt;

  try {
    if (!convo.sessionId) {
      const created = await client.createSession(outbound);
      convo.sessionId = created.sessionId;
      attachStream(key, created.sessionId);
    } else {
      await client.sendMessage(convo.sessionId, outbound);
    }
  } catch (err) {
    convo.busy = false;
    convo.messages.push({
      id: `send_err_${Date.now()}`,
      role: "error",
      sender: "error",
      at: Date.now(),
      body: `Could not reach ${config.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
  redraw();
}

async function respondToApproval(
  interactionId: string,
  decision: "approve" | "deny",
): Promise<void> {
  const key = state.pendingApprovalAgent ?? agentKey(state.chatTarget);
  const convo = getConversation(state, key);
  if (!convo.sessionId || config.demo) {
    setToast(state, decision === "approve" ? "Approved (demo)" : "Denied (demo)");
    redraw();
    return;
  }
  try {
    await client.respondInteraction(convo.sessionId, interactionId, decision);
    setToast(state, decision === "approve" ? "Approved" : "Denied");
  } catch (err) {
    setToast(state, `Approval error: ${err instanceof Error ? err.message : String(err)}`);
  }
  redraw();
}

function startNewSession(): void {
  const key = agentKey(state.chatTarget);
  streamAborts.get(key)?.abort();
  streamAborts.delete(key);
  const convo = getConversation(state, key);
  convo.sessionId = null;
  convo.busy = false;
  convo.runningTool = null;
  convo.activeRunId = null;
  if (state.pendingApprovalAgent === key) {
    state.pendingApproval = null;
    state.pendingApprovalAgent = null;
  }
  convo.messages = [
    {
      id: `fresh_${Date.now()}`,
      role: "agent",
      sender: key,
      at: Date.now(),
      body: state.chatTarget
        ? `Started a fresh session with **${state.chatTarget}**.`
        : "Started a fresh session.",
    },
  ];
  setToast(state, `New ${key} session`);
  redraw();
}

function shutdown(): void {
  for (const ctrl of streamAborts.values()) {
    ctrl.abort();
  }
  streamAborts.clear();
  appHandle?.stop();
  process.exit(0);
}

const callbacks = {
  onSend: (prompt: string) => {
    void sendPrompt(prompt);
  },
  onApprove: (interactionId: string, decision: "approve" | "deny") => {
    void respondToApproval(interactionId, decision);
  },
  onTargetAgent: (slug: string | null) => {
    void setChatTarget(slug);
  },
  onDeleteSpoon: (slug: string) => {
    void deleteForgedAgent(slug);
  },
  onRefresh: () => {
    setToast(state, "Synced");
    void refreshForgeData();
  },
  onNewSession: startNewSession,
  onQuit: shutdown,
};

appHandle = runApp({
  fps: 60,
  theme: FORGE_THEME,
  mouse: true,
  view: (frame) => renderStudio(frame, state, callbacks),
  keys: (key) => handleStudioKey(key, state, callbacks),
  // Agent-native MCP server (`forging-spoons mcp`): external agents can inspect
  // and drive views, while human approval dialogs stay locked to human input.
  agent: agentServer({
    name: "forging-spoons",
    allow: (action) =>
      action.component !== "dialog" &&
      action.ref !== "hitl-approval" &&
      action.ref !== "approval-options",
  }),
});

process.on("unhandledRejection", (reason) => {
  const key = agentKey(state.chatTarget);
  const convo = getConversation(state, key);
  convo.busy = false;
  convo.messages.push({
    id: `unhandled_${Date.now()}`,
    role: "error",
    sender: "error",
    at: Date.now(),
    body: reason instanceof Error ? reason.message : String(reason),
  });
  redraw();
});

if (!config.demo) {
  void refreshForgeData();
  const poll = setInterval(() => {
    void refreshForgeData();
  }, 5000);
  poll.unref?.();
}
