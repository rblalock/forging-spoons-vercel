import { runApp } from "tui";
import { agentServer } from "tui/agent";
import { createDemoSpoons, ForgeHttpClient } from "./protocol.ts";
import {
  applyStreamEvent,
  createStudioState,
  FORGE_THEME,
  handleStudioKey,
  renderStudio,
  setToast,
} from "./studio.ts";

function parseArgs(argv: string[]): {
  baseUrl: string;
  token?: string;
  bypassToken?: string;
  demo: boolean;
} {
  let baseUrl = process.env.EVE_URL ?? "http://127.0.0.1:2000";
  let token = process.env.VERCEL_OIDC_TOKEN ?? process.env.EVE_BEARER_TOKEN;
  let bypassToken = process.env.VERCEL_PROTECTION_BYPASS;
  let demo = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--url" && argv[i + 1]) {
      baseUrl = argv[++i]!;
    } else if (arg === "--token" && argv[i + 1]) {
      token = argv[++i]!;
    } else if (arg === "--bypass" && argv[i + 1]) {
      bypassToken = argv[++i]!;
    } else if (arg === "--demo") {
      demo = true;
    }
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

let streamAbort: AbortController | null = null;
let appHandle: ReturnType<typeof runApp> | null = null;

function redraw(): void {
  appHandle?.redraw();
}

async function refreshForgeData(): Promise<void> {
  if (config.demo) return;
  try {
    const [status, roster] = await Promise.all([client.forgeStatus(), client.listSpoons()]);
    state.status = status;
    state.spoons = roster.spoons;
    state.activeSlug = roster.activeSlug;
    state.connection = "connected";
    state.connectionDetail = `Connected to ${config.baseUrl}`;
    if (!state.selectedSlug && roster.spoons[0]) {
      state.selectedSlug = roster.spoons[0].slug;
      state.selectedFile = roster.spoons[0].files[0]?.path ?? "";
    }
  } catch (err) {
    state.connection = "error";
    state.connectionDetail = err instanceof Error ? err.message : String(err);
  }
  redraw();
}

function attachStream(sessionId: string): void {
  streamAbort?.abort();
  const controller = new AbortController();
  streamAbort = controller;

  void client
    .streamSession(
      sessionId,
      (event) => {
        applyStreamEvent(state, event, () => {
          void refreshForgeData();
        });
        redraw();
      },
      controller.signal,
    )
    .catch((err) => {
      if (controller.signal.aborted) return;
      state.busy = false;
      state.activityText = "Stream interrupted";
      state.messages.push({
        id: `err_${Date.now()}`,
        role: "system",
        at: new Date().toISOString(),
        body: `Stream error: ${err instanceof Error ? err.message : String(err)}`,
      });
      redraw();
    });
}

async function sendPrompt(raw: string): Promise<void> {
  const prompt = raw.trim();
  if (!prompt) return;

  if (prompt === "/quit" || prompt === "/exit") {
    shutdown();
    return;
  }
  if (prompt === "/refresh") {
    setToast(state, "Refreshing Forge status & Spoons…");
    await refreshForgeData();
    return;
  }
  if (prompt === "/spoons") {
    state.tab = "spoons";
    redraw();
    return;
  }
  if (prompt === "/trace") {
    state.tab = "trace";
    redraw();
    return;
  }
  if (prompt === "/new") {
    startNewSession();
    return;
  }
  if (prompt === "/help") {
    state.messages.push({
      id: `help_${Date.now()}`,
      role: "system",
      at: new Date().toISOString(),
      body: "Commands: `/new` new session · `/spoons` open roster · `/trace` open telemetry · `/refresh` sync spoons · `/quit` exit · `Ctrl+1..3` starter prompts · `F1/F2/F3` switch tabs.",
    });
    redraw();
    return;
  }

  state.messages.push({
    id: `you_${Date.now()}`,
    role: "you",
    at: new Date().toISOString(),
    body: prompt,
  });
  state.busy = true;
  state.activityText = "Sending to Blacksmith…";
  redraw();

  if (config.demo) {
    state.busy = false;
    state.activityText = "Demo mode — start `npm run dev:server` for live forging";
    state.messages.push({
      id: `demo_${Date.now()}`,
      role: "blacksmith",
      at: new Date().toISOString(),
      body: "You're running in **`--demo`** showcase mode. Start the live `eve` backend with `npm run dev:server`, then run `npm run tui` (without `--demo`) to forge, verify, and ship real `eve` agents!",
    });
    redraw();
    return;
  }

  try {
    if (!state.sessionId) {
      const created = await client.createSession(prompt);
      state.sessionId = created.sessionId;
      attachStream(created.sessionId);
    } else {
      await client.sendMessage(state.sessionId, prompt);
    }
  } catch (err) {
    state.busy = false;
    state.activityText = "Disconnected — start `npm run dev:server`";
    state.messages.push({
      id: `send_err_${Date.now()}`,
      role: "system",
      at: new Date().toISOString(),
      body: `Could not reach ${config.baseUrl}: ${err instanceof Error ? err.message : String(err)}\n\nStart the local eve server in another terminal with \`npm run dev:server\`, or connect to a Vercel deployment with \`npm run tui -- --url https://<your-app>.vercel.app\`.`,
    });
  }
  redraw();
}

async function respondToApproval(
  interactionId: string,
  decision: "approve" | "deny",
): Promise<void> {
  if (!state.sessionId || config.demo) {
    setToast(state, `Recorded ${decision} (demo)`);
    redraw();
    return;
  }
  try {
    await client.respondInteraction(state.sessionId, interactionId, decision);
    setToast(state, decision === "approve" ? "Approved — Blacksmith is shipping Spoon!" : "Denied — Blacksmith will wait for feedback");
  } catch (err) {
    setToast(state, `Approval error: ${err instanceof Error ? err.message : String(err)}`);
  }
  redraw();
}

async function activateSpoon(slug: string): Promise<void> {
  state.activeSlug = slug;
  setToast(state, `Activated Spoon "${slug}"`);
  redraw();
  if (config.demo) return;
  try {
    await client.activateSpoon(slug);
    await refreshForgeData();
  } catch (err) {
    setToast(state, `Activate failed: ${err instanceof Error ? err.message : String(err)}`);
    redraw();
  }
}

function startNewSession(): void {
  streamAbort?.abort();
  streamAbort = null;
  state.sessionId = null;
  state.busy = false;
  state.pendingApproval = null;
  state.activityText = "Fresh session ready";
  state.messages = [
    {
      id: `fresh_${Date.now()}`,
      role: "blacksmith",
      at: new Date().toISOString(),
      body: "Started a fresh Forging Spoons session. What `eve` agent should we forge next?",
    },
  ];
  setToast(state, "Started new session");
  redraw();
}

function shutdown(): void {
  streamAbort?.abort();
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
  onActivateSpoon: (slug: string) => {
    void activateSpoon(slug);
  },
  onRefresh: () => {
    setToast(state, "Synced with eve server");
    void refreshForgeData();
  },
  onNewSession: startNewSession,
  onQuit: shutdown,
};

appHandle = runApp({
  theme: FORGE_THEME,
  mouse: true,
  view: (frame) => renderStudio(frame, state, callbacks),
  keys: (key) => handleStudioKey(key, state, callbacks),
  // Agent-native MCP server (`forging-spoons mcp`): AI agents can inspect Spoons,
  // switch tabs, and submit prompts, while HITL Approval Dialogs stay human-only.
  agent: agentServer({
    name: "forging-spoons",
    allow: (action) =>
      action.component !== "dialog" &&
      action.ref !== "hitl-approval" &&
      action.ref !== "approval-options",
  }),
});

if (!config.demo) {
  void refreshForgeData();
  const poll = setInterval(() => {
    void refreshForgeData();
  }, 5000);
  poll.unref?.();
}
