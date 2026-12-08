import {
  Button,
  center,
  createMarkdown,
  defaultTheme,
  Dialog,
  easeOut,
  fill,
  type Frame,
  type Key,
  type Line,
  Listbox,
  matchesShortcut,
  type Rect,
  ScrollArea,
  setCell,
  split,
  type StyleInput,
  Textarea,
  text,
  type Theme,
  wrap,
} from "tui";
import type { ForgeStatus, RemoteRunRecord, SpoonRecord, StreamEvent } from "./protocol.ts";

// Monochrome Vercel palette — leaves normal text bg unset so the user's native
// terminal background (dark, light, or translucent) renders uniformly with no black boxes.
const PANEL = "#141414";
const RAISED = "#181818";
const CHIP = "#1e1e1e";
const FG = "#ededed";
const SECOND = "#a1a1a1";
const MUTED = "#6b6b6b";
const FAINT = "#525252";
const THUMB = "#2c2c2c";
const ACCENT = "#3291ff";
const GREEN = "#3ecf8e";
const AMBER = "#f5a623";
const RED = "#ff6166";

const LANE_COLORS: Record<TraceSpan["kind"], `#${string}`> = {
  turn: "#5cc8ec",
  tool: "#3291ff",
  agent: "#3ecf8e",
  approval: "#f5a623",
};

const EIGHTHS = [0x258f, 0x258e, 0x258d, 0x258c, 0x258b, 0x258a, 0x2589];
const FULL_BLOCK = 0x2588;

export const FORGE_THEME: Theme = {
  ...defaultTheme,
  primary: { fg: "#ffffff", bold: true },
  success: { fg: GREEN },
  destructive: { fg: RED },
  muted: { fg: MUTED },
  highlight: { fg: "#ffffff", bg: "#222222", bold: true },
  selected: { fg: "#ffffff", bold: true },
  code: { fg: "#d6d6d6", bg: CHIP },
  link: { fg: FG, underline: true },
  heading: { fg: "#ffffff", bold: true },
  border: { fg: THUMB },
  match: { fg: "#0a0a0a", bg: FG },
};

export interface ChatMessage {
  id: string;
  role: "you" | "agent" | "error";
  sender: string;
  body: string;
  at: number;
}

export interface TraceSpan {
  id: string;
  runId: string;
  agent: string;
  kind: "turn" | "tool" | "agent" | "approval";
  name: string;
  status: "running" | "completed" | "failed" | "paused" | "rejected";
  startMs: number;
  endMs?: number;
  inputPreview?: string;
  detail: string;
  fullInput?: string;
  fullOutput?: string;
}

export interface LogEntry {
  id: string;
  runId: string;
  at: string;
  agent: string;
  level: "info" | "warn" | "error";
  event: string;
  detail: string;
}

export interface RunRecord {
  id: string;
  sessionId: string;
  agent: string;
  channel?: string;
  prompt: string;
  startedAtClock: string;
  startedAtMs: number;
  endedAtMs?: number;
  status: "running" | "completed" | "failed" | "paused";
  spans: TraceSpan[];
  logs: LogEntry[];
}

export interface PendingInteraction {
  interactionId: string;
  kind: string;
  prompt: string;
  toolName?: string;
  toolInput?: string;
  signInName?: string;
  signInUrl?: string;
  signInCode?: string;
}

export interface AgentConversation {
  sessionId: string | null;
  messages: ChatMessage[];
  streamingParts: Record<string, string>;
  activePartId: string | null;
  draft: string;
  busy: boolean;
  busySince: number;
  runningTool: string | null;
  lastPrompt: string;
  activeRunId: string | null;
}

export type AgentsFocus = "agents" | "runs" | "detail";

export interface StudioState {
  tab: "chat" | "agents";
  baseUrl: string;
  connection: "connecting" | "connected" | "demo" | "error";
  connectionDetail: string;
  status: ForgeStatus | null;
  spoons: SpoonRecord[];
  /** Which agent you are currently talking to in Chat: null means the builder. */
  chatTarget: string | null;
  /** Per-agent chat transcripts and eve sessions, keyed by "builder" or spoon slug. */
  conversations: Record<string, AgentConversation>;
  /** Which agent is highlighted in the Agents tab ("builder" or a spoon slug). */
  inspectedAgent: string;
  /** Which pane is active on the Agents tab: agents list -> runs list -> trace/logs detail. */
  agentsPane: AgentsFocus;
  /** Highlighted run id in the runs list. */
  selectedRunId: string;
  /** Drilled-down run id (non-null when viewing trace & logs for one run). */
  drilledRunId: string | null;
  /** Selected span index inside the drilled-down run's trace waterfall. */
  selectedSpanIndex: number;
  /** When true, opens a full scrollable modal showing the complete untruncated span input & output. */
  spanModalOpen: boolean;
  runs: RunRecord[];
  editedAt: number;
  pendingApproval: PendingInteraction | null;
  pendingApprovalAgent: string | null;
  approvalChoice: "approve" | "deny";
  pendingDeleteSlug: string | null;
  deleteChoice: "delete" | "cancel";
  toast: string;
  toastAt: number;
  tokensIn: number;
  tokensOut: number;
}

export function agentKey(chatTarget: string | null): string {
  return chatTarget ?? "builder";
}

export function getConversation(state: StudioState, key: string): AgentConversation {
  let convo = state.conversations[key];
  if (!convo) {
    const isBuilder = key === "builder";
    convo = {
      sessionId: null,
      messages: [
        {
          id: `welcome_${key}`,
          role: "agent",
          sender: key,
          at: -10_000,
          body: isBuilder
            ? "Describe an agent to build, or press **Tab** to open **Agents** and inspect runs or chat directly with one you created."
            : `Connected to **${key}**. Ask it anything, or press **Esc** to return to builder.`,
        },
      ],
      streamingParts: {},
      activePartId: null,
      draft: "",
      busy: false,
      busySince: 0,
      runningTool: null,
      lastPrompt: "",
      activeRunId: null,
    };
    state.conversations[key] = convo;
  }
  return convo;
}

export interface StudioCallbacks {
  onSend: (prompt: string) => void;
  onApprove: (interactionId: string, decision: "approve" | "deny") => void;
  onTargetAgent: (slug: string | null) => void;
  onDeleteSpoon?: (slug: string) => void;
  onRefresh: () => void;
  onNewSession: () => void;
  onQuit: () => void;
}

function nowClock(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function shortSession(sessionId: string): string {
  if (!sessionId) return "local";
  return sessionId.length > 10 ? sessionId.slice(-8) : sessionId;
}

function channelVal(color: string, at: number): number {
  return Number.parseInt(color.slice(at, at + 2), 16);
}

function hexByte(value: number): string {
  const out = Math.round(value).toString(16);
  return out.length < 2 ? `0${out}` : out;
}

function mixHex(from: string, to: string, amount: number): `#${string}` {
  const t = Math.round(Math.max(0, Math.min(1, amount)) * 16) / 16;
  const r = channelVal(from, 1) + (channelVal(to, 1) - channelVal(from, 1)) * t;
  const g = channelVal(from, 3) + (channelVal(to, 3) - channelVal(from, 3)) * t;
  const b = channelVal(from, 5) + (channelVal(to, 5) - channelVal(from, 5)) * t;
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

/** Sub-cell eighth-block span bar (adapted from tui-sdk examples/shared/span.ts). */
function drawSpanBar(
  frame: Frame,
  rect: Rect,
  start: number,
  end: number,
  style: StyleInput,
): void {
  if (rect.columns <= 0 || !(end > start) || end <= 0 || start >= rect.columns) return;
  const from = Math.max(0, Math.round(start * 8));
  const to = Math.min(rect.columns * 8, Math.round(end * 8));
  const plain = frame.styles.style({ fg: style.fg, bg: style.bg });
  const inverse = frame.styles.style({ fg: style.fg, bg: style.bg, inverse: true });

  const left = Math.min(from, rect.columns * 8 - 1);
  const right = Math.max(to, left + 1);
  const first = left >> 3;
  const last = (right - 1) >> 3;
  const before = left & 7;
  const after = right - last * 8;

  for (let row = 0; row < rect.rows; row++) {
    const y = rect.y + row;
    if (first === last) {
      if (!before) {
        setCell(
          frame.cells,
          rect.x + first,
          y,
          after === 8 ? FULL_BLOCK : (EIGHTHS[after - 1] ?? FULL_BLOCK),
          plain,
        );
      } else if (after === 8) {
        setCell(frame.cells, rect.x + first, y, EIGHTHS[before - 1] ?? FULL_BLOCK, inverse);
      } else if (before <= 8 - after) {
        setCell(frame.cells, rect.x + first, y, EIGHTHS[after - before - 1] ?? FULL_BLOCK, plain);
      } else {
        setCell(frame.cells, rect.x + first, y, EIGHTHS[7 - (after - before)] ?? FULL_BLOCK, inverse);
      }
      continue;
    }
    setCell(
      frame.cells,
      rect.x + first,
      y,
      before ? (EIGHTHS[before - 1] ?? FULL_BLOCK) : FULL_BLOCK,
      before ? inverse : plain,
    );
    for (let col = first + 1; col < last; col++) {
      setCell(frame.cells, rect.x + col, y, FULL_BLOCK, plain);
    }
    setCell(
      frame.cells,
      rect.x + last,
      y,
      after === 8 ? FULL_BLOCK : (EIGHTHS[after - 1] ?? FULL_BLOCK),
      plain,
    );
  }
}

export function createStudioState(options: {
  baseUrl: string;
  demo?: boolean;
  initialSpoons?: SpoonRecord[];
}): StudioState {
  const spoons = options.initialSpoons ?? [];
  const now = Date.now();
  const demoRuns: RunRecord[] = options.demo
    ? [
        {
          id: "demo_run_2",
          sessionId: "sess_demo_01",
          agent: "hn-launch-scout",
          prompt: "What AI launches are trending on HN right now?",
          startedAtClock: nowClock(),
          startedAtMs: now - 4200,
          endedAtMs: now - 1100,
          status: "completed",
          spans: [
            {
              id: "d2_turn",
              runId: "demo_run_2",
              agent: "hn-launch-scout",
              kind: "turn",
              name: "hn-launch-scout.turn",
              status: "completed",
              startMs: 0,
              endMs: 3100,
              detail: "completed",
            },
            {
              id: "d2_act",
              runId: "demo_run_2",
              agent: "hn-launch-scout",
              kind: "tool",
              name: "activate_spoon",
              status: "completed",
              startMs: 40,
              endMs: 85,
              detail: "hn-launch-scout",
            },
            {
              id: "d2_runner",
              runId: "demo_run_2",
              agent: "hn-launch-scout",
              kind: "agent",
              name: "spoon_runner",
              status: "completed",
              startMs: 110,
              endMs: 2890,
              detail: "3 matching AI launches found",
            },
          ],
          logs: [
            {
              id: "dl2_3",
              runId: "demo_run_2",
              at: nowClock(),
              agent: "hn-launch-scout",
              level: "info",
              event: "spoon_runner (2.78 s)",
              detail: "3 matching AI launches found",
            },
            {
              id: "dl2_2",
              runId: "demo_run_2",
              at: nowClock(),
              agent: "hn-launch-scout",
              level: "info",
              event: "activate_spoon (45 ms)",
              detail: "activeSlug=hn-launch-scout",
            },
            {
              id: "dl2_1",
              runId: "demo_run_2",
              at: nowClock(),
              agent: "hn-launch-scout",
              level: "info",
              event: "turn.started",
              detail: "target=hn-launch-scout",
            },
          ],
        },
        {
          id: "demo_run_1",
          sessionId: "sess_demo_01",
          agent: "hn-launch-scout",
          prompt: "Forge hn-launch-scout with fetch_hn_top and daily schedule",
          startedAtClock: nowClock(),
          startedAtMs: now - 16000,
          endedAtMs: now - 14580,
          status: "completed",
          spans: [
            {
              id: "d1_turn",
              runId: "demo_run_1",
              agent: "hn-launch-scout",
              kind: "turn",
              name: "builder.turn",
              status: "completed",
              startMs: 0,
              endMs: 1420,
              detail: "completed",
            },
            {
              id: "d1_forge",
              runId: "demo_run_1",
              agent: "hn-launch-scout",
              kind: "tool",
              name: "forge_spoon",
              status: "completed",
              startMs: 110,
              endMs: 580,
              detail: "created hn-launch-scout",
            },
            {
              id: "d1_verify",
              runId: "demo_run_1",
              agent: "hn-launch-scout",
              kind: "tool",
              name: "verify_spoon",
              status: "completed",
              startMs: 610,
              endMs: 920,
              detail: "syntax checks passed",
            },
            {
              id: "d1_ship",
              runId: "demo_run_1",
              agent: "hn-launch-scout",
              kind: "approval",
              name: "ship_spoon",
              status: "completed",
              startMs: 940,
              endMs: 1380,
              detail: "approved",
            },
          ],
          logs: [
            {
              id: "dl1_3",
              runId: "demo_run_1",
              at: nowClock(),
              agent: "hn-launch-scout",
              level: "info",
              event: "ship_spoon (440 ms)",
              detail: "activated live via spoon_runner",
            },
            {
              id: "dl1_2",
              runId: "demo_run_1",
              at: nowClock(),
              agent: "hn-launch-scout",
              level: "info",
              event: "verify_spoon (310 ms)",
              detail: "sandbox syntax checks passed",
            },
            {
              id: "dl1_1",
              runId: "demo_run_1",
              at: nowClock(),
              agent: "hn-launch-scout",
              level: "info",
              event: "forge_spoon (470 ms)",
              detail: "generated blueprint & sandbox files",
            },
          ],
        },
      ]
    : [];

  const state: StudioState = {
    tab: "chat",
    baseUrl: options.baseUrl,
    connection: options.demo ? "demo" : "connecting",
    connectionDetail: options.demo ? "demo" : options.baseUrl,
    status: null,
    spoons,
    chatTarget: null,
    conversations: {},
    inspectedAgent: spoons[0]?.slug ?? "builder",
    agentsPane: "agents",
    selectedRunId: demoRuns[0]?.id ?? "",
    drilledRunId: null,
    selectedSpanIndex: 0,
    spanModalOpen: false,
    runs: demoRuns,
    editedAt: 0,
    pendingApproval: null,
    pendingApprovalAgent: null,
    approvalChoice: "approve",
    pendingDeleteSlug: null,
    deleteChoice: "cancel",
    toast: "",
    toastAt: 0,
    tokensIn: 0,
    tokensOut: 0,
  };
  getConversation(state, "builder");
  return state;
}

export function setToast(state: StudioState, message: string): void {
  state.toast = message;
  state.toastAt = Date.now();
}

export function mergeRemoteRuns(state: StudioState, remoteRuns: RemoteRunRecord[]): void {
  if (remoteRuns.length === 0) return;
  const activeLocalIds = new Set<string>();
  for (const key of Object.keys(state.conversations)) {
    const activeId = state.conversations[key]?.activeRunId;
    if (activeId) activeLocalIds.add(activeId);
  }

  for (const remote of remoteRuns) {
    const mappedSpans: TraceSpan[] = [];
    for (const s of remote.spans) {
      const spanKind: TraceSpan["kind"] =
        s.kind === "subagent" ? "agent" : s.kind === "signin" ? "approval" : s.kind;
      mappedSpans.push({
        id: s.id,
        runId: remote.id,
        agent: remote.agent || "builder",
        kind: spanKind,
        name: s.name,
        status: s.status,
        startMs: s.startMs,
        endMs: s.endMs,
        detail: s.detail ?? s.status,
        fullInput: s.fullInput,
        fullOutput: s.fullOutput,
      });
    }
    const mappedLogs: LogEntry[] = [];
    for (let idx = 0; idx < remote.logs.length; idx++) {
      const l = remote.logs[idx]!;
      mappedLogs.push({
        id: `remote_${remote.id}_${idx}`,
        runId: remote.id,
        at: l.at,
        agent: remote.agent || "builder",
        level: l.level,
        event: l.event,
        detail: l.text,
      });
    }
    const mapped: RunRecord = {
      id: remote.id,
      sessionId: remote.sessionId,
      agent: remote.agent || "builder",
      channel: remote.channel,
      prompt: remote.prompt,
      startedAtClock: remote.startedAtClock,
      startedAtMs: remote.startedAtMs,
      endedAtMs: remote.endedAtMs,
      status: remote.status,
      spans: mappedSpans,
      logs: mappedLogs,
    };

    const existingIdx = state.runs.findIndex(
      (r) =>
        r.id === mapped.id ||
        (r.sessionId === mapped.sessionId &&
          Math.abs(r.startedAtMs - mapped.startedAtMs) < 5_000 &&
          r.agent === mapped.agent),
    );
    if (existingIdx >= 0) {
      const existing = state.runs[existingIdx]!;
      if (activeLocalIds.has(existing.id)) {
        // Keep the live streaming local run intact while still streaming.
        continue;
      }
      state.runs[existingIdx] = mapped;
    } else {
      state.runs.push(mapped);
    }
  }

  state.runs.sort((a, b) => b.startedAtMs - a.startedAtMs);
  if (state.runs.length > 60) {
    state.runs.length = 60;
  }
}

function getOrCreateCurrentRun(
  state: StudioState,
  agent: string,
  convo: AgentConversation,
  fallbackId: string,
  now: number,
): RunRecord {
  if (convo.activeRunId) {
    const existing = state.runs.find((r) => r.id === convo.activeRunId);
    if (existing) return existing;
  }
  const run: RunRecord = {
    id: fallbackId,
    sessionId: convo.sessionId ?? "local",
    agent,
    prompt: convo.lastPrompt || "(message)",
    startedAtClock: nowClock(),
    startedAtMs: now,
    status: "running",
    spans: [],
    logs: [],
  };
  state.runs.unshift(run);
  if (state.runs.length > 50) state.runs.pop();
  convo.activeRunId = run.id;
  return run;
}

function addRunLog(
  run: RunRecord,
  level: LogEntry["level"],
  event: string,
  detail: string,
): void {
  run.logs.unshift({
    id: `log_${Date.now()}_${run.logs.length}`,
    runId: run.id,
    at: nowClock(),
    agent: run.agent,
    level,
    event,
    detail,
  });
  if (run.logs.length > 80) run.logs.pop();
}

export function applyStreamEvent(
  state: StudioState,
  event: StreamEvent,
  onRefreshNeeded?: () => void,
  streamAgent?: string,
): void {
  const data = event.data;
  const agent = streamAgent ?? agentKey(state.chatTarget);
  const convo = getConversation(state, agent);
  const now = Date.now();

  switch (event.type) {
    case "turn.started": {
      const turnId = String(data.turnId ?? `turn_${event.line}_${now}`);
      const runId = `${convo.sessionId ?? "local"}:${turnId}`;
      const run: RunRecord = {
        id: runId,
        sessionId: convo.sessionId ?? "local",
        agent,
        prompt: convo.lastPrompt || "(message)",
        startedAtClock: nowClock(),
        startedAtMs: now,
        status: "running",
        spans: [
          {
            id: turnId,
            runId,
            agent,
            kind: "turn",
            name: agent === "builder" ? "builder.turn" : `${agent}.turn`,
            status: "running",
            startMs: 0,
            detail: "running",
          },
        ],
        logs: [],
      };
      state.runs.unshift(run);
      if (state.runs.length > 50) state.runs.pop();
      convo.activeRunId = runId;
      convo.busy = true;
      convo.busySince = now;
      convo.runningTool = null;
      addRunLog(run, "info", "turn.started", `target=${agent}`);
      break;
    }

    case "content.delta": {
      const partId = String(data.partId ?? "reply");
      const delta = typeof data.delta === "string" ? data.delta : "";
      if (!delta) break;
      convo.streamingParts[partId] = (convo.streamingParts[partId] ?? "") + delta;
      convo.activePartId = partId;
      break;
    }

    case "content.completed": {
      const partId = String(data.partId ?? `part_${event.line}`);
      const phase = String(data.phase ?? "reply");
      const kind = String(data.kind ?? "text");
      const value =
        typeof data.value === "string" ? data.value : convo.streamingParts[partId] ?? "";
      delete convo.streamingParts[partId];
      if (convo.activePartId === partId) convo.activePartId = null;

      if (kind === "text" && value.trim().length > 0 && (phase === "reply" || phase === "narration")) {
        convo.messages.push({
          id: `${partId}_${event.line}`,
          role: "agent",
          sender: agent,
          body: value.trim(),
          at: now,
        });
      }
      break;
    }

    case "call.requested": {
      const run = getOrCreateCurrentRun(state, agent, convo, `run_${event.line}_${now}`, now);
      const callId = String(data.callId ?? `call_${event.line}`);
      const cap = data.capability as Record<string, unknown> | undefined;
      const name = String(
        (cap && typeof cap.name === "string" ? cap.name : undefined) ??
          data.name ??
          data.toolName ??
          "tool",
      );
      const inputObj = data.input as Record<string, unknown> | undefined;
      const slugFromInput =
        inputObj && typeof inputObj.slug === "string" ? inputObj.slug : undefined;
      convo.runningTool = name;
      run.spans.push({
        id: callId,
        runId: run.id,
        agent: slugFromInput ?? run.agent,
        kind: cap?.kind === "agent" || name === "spoon_runner" ? "agent" : "tool",
        name,
        status: "running",
        startMs: Math.max(0, now - run.startedAtMs),
        inputPreview: summarizeJson(data.input, 600),
        detail: summarizeJson(data.input, 600),
        fullInput: formatFullPayload(data.input),
      });
      addRunLog(run, "info", name, summarizeJson(data.input, 400) || "started");
      break;
    }

    case "call.settled": {
      const callId = String(data.callId ?? "");
      const outcome = String(data.outcome ?? "completed");
      const run =
        state.runs.find((r) => r.spans.some((s) => s.id === callId)) ??
        (convo.activeRunId ? state.runs.find((r) => r.id === convo.activeRunId) : undefined);
      const span = run?.spans.find((s) => s.id === callId);
      if (run && span) {
        span.status =
          outcome === "failed" ? "failed" : outcome === "rejected" ? "rejected" : "completed";
        span.endMs = Math.max(span.startMs + 1, now - run.startedAtMs);
        const detail = outcome === "completed" ? summarizeJson(data.output, 1200) || "ok" : outcome;
        span.detail = detail;
        span.fullOutput =
          outcome === "completed" ? formatFullPayload(data.output) || "ok" : outcome;
        if (convo.runningTool === span.name) convo.runningTool = null;
        addRunLog(
          run,
          outcome === "failed" ? "error" : outcome === "rejected" ? "warn" : "info",
          `${span.name} (${formatDuration(span.endMs - span.startMs)})`,
          summarizeJson(data.output, 600) || outcome,
        );
        if (
          span.name === "forge_spoon" ||
          span.name === "update_spoon" ||
          span.name === "delete_spoon" ||
          span.name === "verify_spoon" ||
          span.name === "ship_spoon" ||
          span.name === "activate_spoon" ||
          span.name === "call_spoon"
        ) {
          onRefreshNeeded?.();
        }
      }
      break;
    }

    case "interaction.opened": {
      const run = getOrCreateCurrentRun(state, agent, convo, `run_${event.line}_${now}`, now);
      const interactionId = String(data.interactionId ?? "");
      const req = (data.request as Record<string, unknown>) ?? {};
      const kind = String(req.kind ?? "approval");
      const signIn = (req.signIn as Record<string, unknown>) ?? undefined;
      const signInUrl =
        signIn && typeof signIn.url === "string"
          ? signIn.url
          : typeof req.url === "string"
            ? req.url
            : undefined;
      const signInCode =
        signIn && typeof signIn.userCode === "string"
          ? signIn.userCode
          : typeof req.userCode === "string"
            ? req.userCode
            : undefined;
      const signInName =
        signIn && typeof signIn.displayName === "string"
          ? signIn.displayName
          : signIn && typeof signIn.name === "string"
            ? signIn.name
            : typeof req.toolName === "string"
              ? req.toolName
              : undefined;
      const prompt = String(
        req.prompt ??
          req.question ??
          (kind === "sign-in"
            ? `Sign in to ${signInName ?? "connected service"} to continue.`
            : `Approve ${String(req.toolName ?? "action")}?`),
      );
      state.pendingApproval = {
        interactionId,
        kind,
        prompt,
        toolName: typeof req.toolName === "string" ? req.toolName : undefined,
        toolInput: req.toolInput !== undefined ? summarizeJson(req.toolInput) : undefined,
        signInName,
        signInUrl,
        signInCode,
      };
      state.pendingApprovalAgent = agent;
      state.approvalChoice = "approve";
      run.status = "paused";
      run.spans.push({
        id: interactionId || `hitl_${event.line}`,
        runId: run.id,
        agent: run.agent,
        kind: "approval",
        name: kind === "sign-in" ? `sign-in:${signInName ?? "oauth"}` : String(req.toolName ?? "approval"),
        status: "paused",
        startMs: Math.max(0, now - run.startedAtMs),
        detail: signInUrl ? `${prompt} (${signInUrl})` : prompt,
      });
      addRunLog(run, "warn", kind === "sign-in" ? "signin.opened" : "approval.opened", prompt);
      break;
    }

    case "interaction.settled": {
      const interactionId = String(data.interactionId ?? "");
      const outcome = String(data.outcome ?? "answered");
      if (state.pendingApproval?.interactionId === interactionId) {
        state.pendingApproval = null;
        state.pendingApprovalAgent = null;
      }
      const run = state.runs.find((r) => r.spans.some((s) => s.id === interactionId));
      const span = run?.spans.find((s) => s.id === interactionId);
      if (run && span) {
        run.status = "running";
        span.status = outcome === "denied" ? "rejected" : "completed";
        span.endMs = Math.max(span.startMs + 1, now - run.startedAtMs);
        span.detail = outcome;
        addRunLog(run, outcome === "denied" ? "warn" : "info", "approval.settled", outcome);
      }
      break;
    }

    case "usage.recorded": {
      const inputTokens = Number(data.inputTokens ?? data.promptTokens ?? 0);
      const outputTokens = Number(data.outputTokens ?? data.completionTokens ?? 0);
      if (Number.isFinite(inputTokens)) state.tokensIn += inputTokens;
      if (Number.isFinite(outputTokens)) state.tokensOut += outputTokens;
      break;
    }

    case "turn.settled": {
      const turnId = String(data.turnId ?? "");
      const outcome = String(data.outcome ?? "completed");
      const errObj = data.error as Record<string, unknown> | undefined;
      const errMsg =
        errObj && typeof errObj.message === "string"
          ? errObj.message
          : typeof data.message === "string"
            ? data.message
            : "";
      const isFailure = outcome === "failed" || outcome === "errored" || Boolean(errObj);
      convo.busy = false;
      convo.runningTool = null;

      const run =
        state.runs.find((r) => r.spans.some((s) => s.id === turnId)) ??
        (convo.activeRunId ? state.runs.find((r) => r.id === convo.activeRunId) : undefined);
      if (run) {
        run.status = isFailure ? "failed" : "completed";
        run.endedAtMs = Math.max(run.startedAtMs + 1, now);
        const turnSpan = run.spans.find((s) => s.id === turnId || s.kind === "turn");
        if (turnSpan) {
          turnSpan.status = isFailure ? "failed" : "completed";
          turnSpan.endMs = Math.max(turnSpan.startMs + 1, now - run.startedAtMs);
          turnSpan.detail = errMsg ? errMsg.slice(0, 72) : outcome;
        }
        addRunLog(
          run,
          isFailure ? "error" : "info",
          isFailure ? "turn.failed" : "turn.settled",
          errMsg || outcome,
        );
      }
      convo.activeRunId = null;

      if (isFailure) {
        const hint =
          errObj && typeof errObj.hint === "string" ? `\n\n${errObj.hint}` : "";
        convo.messages.push({
          id: `turn_err_${event.line}_${now}`,
          role: "error",
          sender: "error",
          at: now,
          body: `${errMsg || "Turn failed."}${hint}`,
        });
      }
      onRefreshNeeded?.();
      break;
    }

    case "session.ended": {
      const outcome = String(data.outcome ?? "completed");
      const errObj = data.error as Record<string, unknown> | undefined;
      if (outcome === "failed" || errObj) {
        convo.busy = false;
        convo.runningTool = null;
        const msg =
          errObj && typeof errObj.message === "string"
            ? errObj.message
            : "Session ended with an error.";
        convo.messages.push({
          id: `sess_err_${event.line}_${now}`,
          role: "error",
          sender: "error",
          at: now,
          body: msg,
        });
        const run = convo.activeRunId
          ? state.runs.find((r) => r.id === convo.activeRunId)
          : undefined;
        if (run) {
          run.status = "failed";
          run.endedAtMs = now;
          addRunLog(run, "error", "session.ended", msg);
        }
        convo.activeRunId = null;
      }
      break;
    }
  }
}

function summarizeJson(value: unknown, maxLen = 400): string {
  if (value === undefined || value === null) return "";
  try {
    const raw = (typeof value === "string" ? value : JSON.stringify(value))
      .replace(/\s+/g, " ")
      .trim();
    return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
  } catch {
    return "";
  }
}

function formatFullPayload(value: unknown, maxLen = 16_000): string {
  if (value === undefined || value === null) return "";
  try {
    const raw = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
  } catch {
    return "";
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function runsForAgent(state: StudioState, agentSlug: string): RunRecord[] {
  return state.runs.filter((r) => r.agent === agentSlug);
}

interface RenderedRow {
  line: Line;
  code: boolean;
}

let cachedMd: ReturnType<typeof createMarkdown> | null = null;

function markdownRows(frame: Frame, body: string, columns: number): RenderedRow[] {
  const md = cachedMd ?? createMarkdown(frame.styles, FORGE_THEME);
  cachedMd = md;
  const codeStyle = frame.styles.style(FORGE_THEME.code);
  const rawLines = md.lines(body, Math.max(16, columns));
  const inCode = rawLines.map((line) => {
    const [indent, only] = line;
    return (
      line.length === 2 &&
      indent?.style === 0 &&
      indent.text === "  " &&
      only?.style === codeStyle
    );
  });

  const rows: RenderedRow[] = [];
  rawLines.forEach((line, idx) => {
    const blankInCode =
      line.length === 1 &&
      line[0]?.style === 0 &&
      line[0].text === "  " &&
      rows[rows.length - 1]?.code === true;
    const here = inCode[idx] === true || blankInCode;
    const before = idx > 0 && (inCode[idx - 1] === true || rows[rows.length - 1]?.code === true);
    if (here && !before) rows.push({ line: [], code: true });
    if (!here && before && rows[rows.length - 1]?.code === true) rows.push({ line: [], code: true });
    rows.push({
      line:
        inCode[idx] === true
          ? [{ text: line[1]?.text ?? "", style: frame.styles.style({ fg: FG, bg: PANEL }) }]
          : here
            ? []
            : line,
      code: here,
    });
  });
  if (rows[rows.length - 1]?.code === true) rows.push({ line: [], code: true });
  return rows;
}

function buildChatRows(frame: Frame, state: StudioState, width: number): RenderedRow[] {
  const styles = frame.styles;
  const muted = styles.style({ fg: MUTED });
  const accent = styles.style({ fg: ACCENT, bold: true });
  const red = styles.style({ fg: RED });
  const plain = styles.style({ fg: FG });
  const key = agentKey(state.chatTarget);
  const convo = getConversation(state, key);
  const rows: RenderedRow[] = [];
  const safeWidth = Math.max(16, width);

  for (const msg of convo.messages) {
    if (msg.role === "you") {
      rows.push({ line: [{ text: "you", style: muted }], code: false });
      const shown = easeOut(Math.max(0, Math.min(1, (Date.now() - msg.at) / 180)));
      const bodyStyle = styles.style({ fg: mixHex(MUTED, FG, shown) });
      for (const rawLine of msg.body.split("\n")) {
        const wrapped = wrap(rawLine, safeWidth);
        for (const piece of wrapped.length > 0 ? wrapped : [""]) {
          rows.push({ line: [{ text: piece, style: bodyStyle }], code: false });
        }
      }
      rows.push({ line: [], code: false });
    } else if (msg.role === "error") {
      rows.push({ line: [{ text: "error", style: red }], code: false });
      for (const rawLine of msg.body.split("\n")) {
        const wrapped = wrap(rawLine, safeWidth);
        for (const piece of wrapped.length > 0 ? wrapped : [""]) {
          rows.push({ line: [{ text: piece, style: red }], code: false });
        }
      }
      rows.push({ line: [], code: false });
    } else {
      const isForged = msg.sender !== "builder";
      rows.push({
        line: [{ text: msg.sender, style: isForged ? accent : muted }],
        code: false,
      });
      rows.push(...markdownRows(frame, msg.body, safeWidth));
      rows.push({ line: [], code: false });
    }
  }

  if (convo.busy) {
    const isForged = key !== "builder";
    rows.push({
      line: [{ text: key, style: isForged ? accent : muted }],
      code: false,
    });

    if (convo.activePartId && convo.streamingParts[convo.activePartId]) {
      rows.push(...markdownRows(frame, convo.streamingParts[convo.activePartId] ?? "", safeWidth));
    } else if (convo.runningTool) {
      rows.push({
        line: [
          { text: "· ", style: styles.style({ fg: ACCENT }) },
          { text: convo.runningTool, style: plain },
        ],
        code: false,
      });
    } else {
      const word = "Thinking";
      const elapsed = Math.max(0, Date.now() - convo.busySince);
      const pos = ((elapsed / 900) % 1) * (word.length + 8) - 4;
      const shimmer: Line = [];
      for (let i = 0; i < word.length; i++) {
        const near = Math.max(0, 1 - Math.abs(i - pos) / 4);
        const lit = near * near * (3 - 2 * near);
        shimmer.push({
          text: word.charAt(i),
          style: styles.style({ fg: mixHex(MUTED, FG, lit) }),
        });
      }
      rows.push({ line: shimmer, code: false });
    }
    rows.push({ line: [], code: false });
  }

  return rows;
}

export function renderStudio(frame: Frame, state: StudioState, cb: StudioCallbacks): void {
  const styles = frame.styles;
  const base = styles.style({ fg: FG });
  const strong = styles.style({ fg: "#ffffff", bold: true });
  const second = styles.style({ fg: SECOND });
  const muted = styles.style({ fg: MUTED });
  const faint = styles.style({ fg: FAINT });
  const accent = styles.style({ fg: ACCENT, bold: true });
  const green = styles.style({ fg: GREEN });
  const red = styles.style({ fg: RED });
  const raised = styles.style({ fg: FG, bg: RAISED });
  const raisedMuted = styles.style({ fg: MUTED, bg: RAISED });
  const panel = styles.style({ fg: FG, bg: PANEL });

  const anyBusy = Object.values(state.conversations).some((c) => c.busy);
  if (anyBusy || (state.toast && Date.now() - state.toastAt < 3000)) {
    frame.animate();
  }

  const columns = frame.rect.columns;
  const rows = frame.rect.rows;
  const margin = 2;
  const width = Math.max(20, columns - margin * 2);

  // Header row (y = 1)
  let hx = text(frame, margin, 1, "forging spoons", strong);
  hx += 3;

  const chatLabel = "Chat";
  const agentsLabel =
    state.spoons.length > 0 ? `Agents (${state.spoons.length})` : "Agents";

  text(frame, hx, 1, chatLabel, state.tab === "chat" ? strong : muted);
  const agentsX = hx + chatLabel.length + 3;
  text(frame, agentsX, 1, agentsLabel, state.tab === "agents" ? strong : muted);

  const envLabel =
    state.connection === "connected"
      ? state.status?.runtime === "vercel"
        ? "vercel"
        : "local"
      : state.connection === "demo"
        ? "demo"
        : state.connection === "error"
          ? "offline"
          : "connecting";
  const dotStyle =
    state.connection === "connected"
      ? green
      : state.connection === "error"
        ? red
        : muted;
  const targetName = state.chatTarget ?? "builder";
  const rightTextLen = targetName.length + 3 + 2 + envLabel.length;
  const rx = columns - margin - rightTextLen;
  if (rx > agentsX + agentsLabel.length + 2) {
    let cur = text(frame, rx, 1, targetName, state.chatTarget ? accent : second);
    cur = text(frame, cur, 1, " · ", faint);
    cur = text(frame, cur, 1, "● ", dotStyle);
    text(frame, cur, 1, envLabel, muted);
  }

  const bodyRect: Rect = { x: margin, y: 3, columns: width, rows: Math.max(4, rows - 4) };

  if (state.tab === "chat") {
    renderChatView(frame, bodyRect, state, cb, {
      base,
      strong,
      muted,
      faint,
      accent,
      raised,
      raisedMuted,
      panel,
    });
    Button.Root(
      frame,
      {
        id: "tab-to-agents",
        label: agentsLabel,
        onFocus: () => {
          state.tab = "agents";
          state.agentsPane = "agents";
          state.drilledRunId = null;
          frame.animate();
        },
        onPress: () => {
          state.tab = "agents";
          state.agentsPane = "agents";
          state.drilledRunId = null;
          frame.animate();
        },
      },
      (btn) =>
        Button.Content(
          btn,
          { x: agentsX, y: 1, columns: agentsLabel.length, rows: 1 },
          () => {
            text(frame, agentsX, 1, agentsLabel, muted);
          },
        ),
    );
  } else {
    renderAgentsView(frame, bodyRect, state, cb, {
      base,
      strong,
      second,
      muted,
      faint,
      accent,
      green,
      red,
      panel,
    });
    Button.Root(
      frame,
      {
        id: "tab-to-chat",
        label: chatLabel,
        onFocus: () => {
          state.tab = "chat";
          frame.animate();
        },
        onPress: () => {
          state.tab = "chat";
          frame.animate();
        },
      },
      (btn) =>
        Button.Content(
          btn,
          { x: hx, y: 1, columns: chatLabel.length, rows: 1 },
          () => {
            text(frame, hx, 1, chatLabel, muted);
          },
        ),
    );
  }

  // Footer row (y = rows - 1)
  const footerY = rows - 1;
  if (state.toast && Date.now() - state.toastAt < 3000) {
    text(frame, margin, footerY, state.toast, green);
  } else if (state.tab === "chat") {
    let fx = text(frame, margin, footerY, "tab", muted);
    fx = text(frame, fx, footerY, " agents   ", faint);
    if (state.spoons.length > 0) {
      fx = text(frame, fx, footerY, "ctrl+t", muted);
      fx = text(frame, fx, footerY, " switch agent   ", faint);
    }
    fx = text(frame, fx, footerY, "enter", muted);
    fx = text(frame, fx, footerY, " send   ", faint);
    if (state.chatTarget) {
      fx = text(frame, fx, footerY, "esc", muted);
      fx = text(frame, fx, footerY, " builder   ", faint);
    }
    fx = text(frame, fx, footerY, "ctrl+c", muted);
    text(frame, fx, footerY, " quit", faint);
  } else if (state.drilledRunId) {
    let fx = text(frame, margin, footerY, "esc / ←", muted);
    fx = text(frame, fx, footerY, " sessions   ", faint);
    fx = text(frame, fx, footerY, "[ ]", muted);
    fx = text(frame, fx, footerY, " span   ", faint);
    fx = text(frame, fx, footerY, "enter", muted);
    fx = text(frame, fx, footerY, " full span   ", faint);
    fx = text(frame, fx, footerY, "↑↓ / wheel", muted);
    fx = text(frame, fx, footerY, " scroll logs   ", faint);
    fx = text(frame, fx, footerY, "tab", muted);
    fx = text(frame, fx, footerY, " chat   ", faint);
    fx = text(frame, fx, footerY, "ctrl+c", muted);
    text(frame, fx, footerY, " quit", faint);
  } else if (state.agentsPane === "runs") {
    let fx = text(frame, margin, footerY, "enter / →", muted);
    fx = text(frame, fx, footerY, " open trace & logs   ", faint);
    fx = text(frame, fx, footerY, "esc / ←", muted);
    fx = text(frame, fx, footerY, " agents   ", faint);
    fx = text(frame, fx, footerY, "tab", muted);
    fx = text(frame, fx, footerY, " chat   ", faint);
    fx = text(frame, fx, footerY, "ctrl+c", muted);
    text(frame, fx, footerY, " quit", faint);
  } else {
    let fx = text(frame, margin, footerY, "enter", muted);
    fx = text(frame, fx, footerY, " chat with agent   ", faint);
    fx = text(frame, fx, footerY, "→", muted);
    fx = text(frame, fx, footerY, " sessions   ", faint);
    if (state.inspectedAgent !== "builder" && cb.onDeleteSpoon) {
      fx = text(frame, fx, footerY, "d", muted);
      fx = text(frame, fx, footerY, " delete   ", faint);
    }
    fx = text(frame, fx, footerY, "tab", muted);
    fx = text(frame, fx, footerY, " chat   ", faint);
    fx = text(frame, fx, footerY, "ctrl+c", muted);
    text(frame, fx, footerY, " quit", faint);
  }

  if (state.tokensIn + state.tokensOut > 0 && columns > 72) {
    const tok = `${state.tokensIn + state.tokensOut} tokens`;
    text(frame, columns - margin - tok.length, footerY, tok, faint);
  }

  const approval = state.pendingApproval;

  // Full scrollable Span Inspector Dialog (press Enter on a drilled-down run's selected span)
  const inspectedRun =
    state.spanModalOpen && state.drilledRunId
      ? state.runs.find((r) => r.id === state.drilledRunId) ?? null
      : null;
  const inspectedSpan = inspectedRun
    ? [...inspectedRun.spans].sort((a, b) => a.startMs - b.startMs)[state.selectedSpanIndex] ?? null
    : null;
  Dialog.Root(
    frame,
    {
      id: "span-inspector",
      open: inspectedSpan !== null && approval === null,
      title: inspectedSpan ? ` ${inspectedSpan.name} ` : " Span ",
      onOpenChange: (open) => {
        if (!open) state.spanModalOpen = false;
      },
    },
    (root) => {
      const boxW = Math.min(96, Math.max(44, columns - 6));
      const boxH = Math.min(28, Math.max(12, rows - 6));
      Dialog.Content(root, center(frame.rect, boxW, boxH), (content) => {
        if (!inspectedSpan || !inspectedRun) return;
        const inner: Rect = {
          x: content.rect.x + 1,
          y: content.rect.y,
          columns: Math.max(12, content.rect.columns - 2),
          rows: content.rect.rows,
        };
        const dur = formatDuration(
          (inspectedSpan.endMs ?? Date.now() - inspectedRun.startedAtMs) - inspectedSpan.startMs,
        );
        text(
          frame,
          inner.x,
          inner.y,
          `${inspectedSpan.kind} · ${dur} · ${inspectedSpan.status}`,
          muted,
          inner,
        );

        const bodyLines: string[] = [];
        const wrapW = Math.max(16, inner.columns - 2);
        const pushSection = (heading: string, contentText: string) => {
          bodyLines.push(heading);
          for (const rawLine of contentText.split("\n")) {
            const pieces = wrap(rawLine, wrapW);
            bodyLines.push(...(pieces.length > 0 ? pieces : [""]));
          }
          bodyLines.push("");
        };

        if (inspectedSpan.fullInput) {
          pushSection("INPUT", inspectedSpan.fullInput);
        }
        const outText = inspectedSpan.fullOutput ?? inspectedSpan.detail;
        if (outText) {
          pushSection("OUTPUT", outText);
        }
        if (bodyLines.length === 0) {
          bodyLines.push("(no payload recorded)");
        }

        ScrollArea.Root(
          frame,
          {
            id: "span-modal-scroll",
            label: "Span Detail",
            autoFocus: true,
            lines: bodyLines,
          },
          (area) =>
            ScrollArea.Viewport(area, {
              x: inner.x,
              y: inner.y + 2,
              columns: inner.columns,
              rows: Math.max(1, inner.rows - 4),
            }),
        );
        text(frame, inner.x, inner.y + inner.rows - 1, "↑↓ / wheel scroll · esc close", faint, inner);
      });
    },
  );

  // HITL Approval & Sign-In Dialog
  const isSignIn = approval !== null && approval.kind === "sign-in";
  Dialog.Root(
    frame,
    {
      id: "hitl-approval",
      open: approval !== null,
      title: isSignIn ? " Sign-in required " : " Approval required ",
      onOpenChange: (open) => {
        if (!open && state.pendingApproval) {
          const id = state.pendingApproval.interactionId;
          state.pendingApproval = null;
          if (!isSignIn) {
            cb.onApprove(id, "deny");
          }
        }
      },
    },
    (root) => {
      const boxW = Math.min(72, Math.max(40, columns - 6));
      const boxH = isSignIn ? 12 : 11;
      Dialog.Content(root, center(frame.rect, boxW, boxH), (content) => {
        if (!approval) return;
        const inner: Rect = {
          x: content.rect.x + 1,
          y: content.rect.y,
          columns: Math.max(10, content.rect.columns - 2),
          rows: content.rect.rows,
        };
        if (isSignIn) {
          text(
            frame,
            inner.x,
            inner.y,
            approval.signInName ?? "Connected service",
            strong,
            inner,
          );
          text(frame, inner.x, inner.y + 1, approval.prompt, base, inner);
          if (approval.signInUrl) {
            const urlLines = wrap(approval.signInUrl, inner.columns);
            urlLines.slice(0, 3).forEach((line, idx) => {
              text(frame, inner.x, inner.y + 3 + idx, line, accent, inner);
            });
          }
          if (approval.signInCode) {
            text(frame, inner.x, inner.y + 6, `Code: ${approval.signInCode}`, strong, inner);
          }
          text(
            frame,
            inner.x,
            inner.y + inner.rows - 1,
            "Open the URL in your browser to authorize — turn resumes automatically · esc dismiss",
            faint,
            inner,
          );
          return;
        }
        if (approval.toolName) {
          text(frame, inner.x, inner.y, approval.toolName, strong, inner);
        }
        text(frame, inner.x, inner.y + 1, approval.prompt, base, inner);
        if (approval.toolInput) {
          text(frame, inner.x, inner.y + 2, approval.toolInput, muted, inner);
        }
        Listbox.Root(
          frame,
          {
            id: "approval-options",
            label: "Approval Decision",
            autoFocus: true,
            items: [
              { value: "approve", label: "Approve" },
              { value: "deny", label: "Deny" },
            ],
            highlighted: state.approvalChoice,
            onHighlight: (val) => {
              if (val === "approve" || val === "deny") state.approvalChoice = val;
            },
            onValueChange: (val) => {
              const id = approval.interactionId;
              state.pendingApproval = null;
              cb.onApprove(id, val === "approve" ? "approve" : "deny");
            },
          },
          (menu) =>
            Listbox.Content(menu, {
              x: inner.x,
              y: inner.y + 4,
              columns: inner.columns,
              rows: 2,
            }),
        );
        text(
          frame,
          inner.x,
          inner.y + 7,
          "enter confirms · esc denies · or 👍 / 👎 on iMessage",
          faint,
          inner,
        );
      });
    },
  );

  // Delete forged agent confirmation Dialog
  const deleteSlug = state.pendingDeleteSlug;
  Dialog.Root(
    frame,
    {
      id: "delete-agent-confirm",
      open: deleteSlug !== null && approval === null,
      title: " Delete forged agent ",
      onOpenChange: (open) => {
        if (!open) state.pendingDeleteSlug = null;
      },
    },
    (root) => {
      const boxW = Math.min(56, Math.max(36, columns - 6));
      Dialog.Content(root, center(frame.rect, boxW, 9), (content) => {
        if (!deleteSlug) return;
        const inner: Rect = {
          x: content.rect.x + 1,
          y: content.rect.y,
          columns: Math.max(10, content.rect.columns - 2),
          rows: content.rect.rows,
        };
        text(frame, inner.x, inner.y, `Delete "${deleteSlug}" permanently?`, strong, inner);
        text(frame, inner.x, inner.y + 1, "Removes the agent from live registry / Blob.", muted, inner);
        Listbox.Root(
          frame,
          {
            id: "delete-agent-options",
            label: "Confirm Delete",
            autoFocus: true,
            items: [
              { value: "cancel", label: "Cancel" },
              { value: "delete", label: `Delete ${deleteSlug}` },
            ],
            highlighted: state.deleteChoice,
            onHighlight: (val) => {
              if (val === "cancel" || val === "delete") state.deleteChoice = val;
            },
            onValueChange: (val) => {
              const slug = state.pendingDeleteSlug;
              state.pendingDeleteSlug = null;
              if (val === "delete" && slug) {
                cb.onDeleteSpoon?.(slug);
              }
            },
          },
          (menu) =>
            Listbox.Content(menu, {
              x: inner.x,
              y: inner.y + 3,
              columns: inner.columns,
              rows: 2,
            }),
        );
        text(frame, inner.x, inner.y + 6, "enter confirms · esc cancels", faint, inner);
      });
    },
  );
}

function renderChatView(
  frame: Frame,
  rect: Rect,
  state: StudioState,
  cb: StudioCallbacks,
  palette: {
    base: number;
    strong: number;
    muted: number;
    faint: number;
    accent: number;
    raised: number;
    raisedMuted: number;
    panel: number;
  },
): void {
  const convo = getConversation(state, agentKey(state.chatTarget));
  const prefix = state.chatTarget ? `${state.chatTarget} › ` : "› ";
  const prefixStyle = frame.styles.style({
    fg: state.chatTarget ? ACCENT : SECOND,
    bg: RAISED,
    bold: Boolean(state.chatTarget),
  });

  Textarea.Root(
    frame,
    {
      id: "composer",
      label: "Message",
      autoFocus: state.pendingApproval === null,
      value: convo.draft,
      onValueChange: (value) => {
        convo.draft = value;
        state.editedAt = Date.now();
      },
      onSubmit: (value) => {
        const trimmed = value.trim();
        if (!trimmed) return;
        convo.draft = "";
        cb.onSend(trimmed);
      },
    },
    (root) => {
      const fieldCols = Math.max(10, rect.columns - prefix.length - 4);
      const fieldRows = Math.min(5, Math.max(1, root.api.rows(fieldCols)));
      const stripRows = fieldRows + 2;
      const strip: Rect = {
        x: rect.x,
        y: rect.y + rect.rows - stripRows,
        columns: rect.columns,
        rows: stripRows,
      };
      fill(frame.cells, strip, palette.raised);
      text(frame, strip.x + 2, strip.y + 1, prefix, prefixStyle);
      Textarea.Field(root, {
        x: strip.x + 2 + prefix.length,
        y: strip.y + 1,
        columns: fieldCols,
        rows: fieldRows,
      });

      if (convo.draft.length === 0) {
        const placeholder = state.chatTarget
          ? `Message ${state.chatTarget} (ctrl+t switch · esc builder)`
          : state.spoons.length > 0
            ? "Ask to build an agent, or ctrl+t to switch agents"
            : "Ask to build an agent, or press Tab to open Agents";
        text(
          frame,
          strip.x + 3 + prefix.length,
          strip.y + 1,
          placeholder,
          palette.raisedMuted,
          strip,
        );
      }

      const transcriptRect: Rect = {
        x: rect.x,
        y: rect.y,
        columns: rect.columns,
        rows: Math.max(1, strip.y - rect.y - 1),
      };
      const rows = buildChatRows(frame, state, transcriptRect.columns - 2);
      ScrollArea.Root(
        frame,
        {
          id: "transcript",
          label: "Transcript",
          tabIndex: -1,
          total: rows.length,
          stickToEnd: true,
        },
        (area) =>
          ScrollArea.Viewport(area, transcriptRect, (viewport) => {
            const offset = viewport.api.offset();
            const vr = viewport.rect;
            for (let r = 0; r < vr.rows && offset + r < rows.length; r++) {
              const item = rows[offset + r];
              if (!item) continue;
              const y = vr.y + r;
              let x = vr.x;
              if (item.code) {
                fill(frame.cells, { x, y, columns: vr.columns, rows: 1 }, palette.panel);
                x += 2;
              }
              for (const span of item.line) {
                x = text(frame, x, y, span.text, span.style, vr);
              }
            }
          }),
      );
    },
  );
}

function renderAgentsView(
  frame: Frame,
  rect: Rect,
  state: StudioState,
  cb: StudioCallbacks,
  palette: {
    base: number;
    strong: number;
    second: number;
    muted: number;
    faint: number;
    accent: number;
    green: number;
    red: number;
    panel: number;
  },
): void {
  const [listCol, detailCol] = split(rect, "columns", [24, -1], 2);
  if (!listCol || !detailCol) return;

  const items = [
    { value: "builder", label: state.chatTarget === null ? "● builder" : "  builder" },
    ...state.spoons.map((s) => {
      const activeMark = state.chatTarget === s.slug ? "● " : "  ";
      return { value: s.slug, label: `${activeMark}${s.slug}` };
    }),
  ];

  if (!items.some((i) => i.value === state.inspectedAgent)) {
    state.inspectedAgent = items[0]?.value ?? "builder";
  }

  const agentRuns = runsForAgent(state, state.inspectedAgent);
  if (!agentRuns.some((r) => r.id === state.selectedRunId)) {
    state.selectedRunId = agentRuns[0]?.id ?? "";
  }
  const drilledRun = state.drilledRunId
    ? (agentRuns.find((r) => r.id === state.drilledRunId) ?? null)
    : null;
  if (state.drilledRunId && !drilledRun) {
    state.drilledRunId = null;
    state.agentsPane = "agents";
  }

  // Left column: interactive Listbox when focused on agents, clean static list otherwise
  text(
    frame,
    listCol.x,
    listCol.y,
    "agents",
    state.agentsPane === "agents" ? palette.strong : palette.muted,
  );
  if (state.agentsPane === "agents") {
    Listbox.Root(
      frame,
      {
        id: "agents-list",
        label: "Agents",
        autoFocus: state.pendingApproval === null,
        items,
        highlighted: state.inspectedAgent,
        onHighlight: (val) => {
          if (val !== state.inspectedAgent) {
            state.inspectedAgent = val;
            state.drilledRunId = null;
            state.selectedSpanIndex = 0;
          }
        },
        onValueChange: (val) => {
          state.inspectedAgent = val;
          state.tab = "chat";
          cb.onTargetAgent(val === "builder" ? null : val);
          frame.animate();
        },
      },
      (root) => {
        Listbox.Content(root, {
          x: listCol.x,
          y: listCol.y + 1,
          columns: listCol.columns,
          rows: Math.max(1, listCol.rows - 1),
        });
      },
    );
  } else {
    items.slice(0, Math.max(1, listCol.rows - 1)).forEach((item, idx) => {
      const y = listCol.y + 1 + idx;
      const isInspected = item.value === state.inspectedAgent;
      text(
        frame,
        listCol.x,
        y,
        item.label,
        isInspected ? palette.strong : palette.muted,
        listCol,
      );
    });
  }

  // Right pane: summary header + either Sessions/Runs list OR drilled-down Trace + Logs
  const spoon =
    state.inspectedAgent === "builder"
      ? null
      : (state.spoons.find((s) => s.slug === state.inspectedAgent) ?? null);

  const [summaryRect, contentRect] = split(detailCol, "rows", [3, -1], 1);
  if (!summaryRect || !contentRect) return;

  if (spoon) {
    const statusText =
      spoon.status === "live" || spoon.status === "deployed"
        ? "live"
        : spoon.status === "verified"
          ? "verified"
          : "draft";
    const statusStyle =
      statusText === "live"
        ? palette.green
        : statusText === "verified"
          ? palette.accent
          : palette.muted;
    let sx = text(frame, summaryRect.x, summaryRect.y, spoon.name, palette.strong, summaryRect);
    sx = text(frame, sx, summaryRect.y, "  ", palette.muted, summaryRect);
    text(frame, sx, summaryRect.y, `● ${statusText}`, statusStyle, summaryRect);
    text(frame, summaryRect.x, summaryRect.y + 1, spoon.tagline, palette.second, summaryRect);
    const toolsText = spoon.blueprint.tools.map((t) => t.name).join(", ") || "none";
    const conns = spoon.blueprint.connections ?? [];
    const connText = conns.length > 0 ? ` · connections: ${conns.map((c) => c.name).join(", ")}` : "";
    const schedText =
      spoon.blueprint.schedules.length > 0
        ? ` · schedule ${spoon.blueprint.schedules[0]!.cron}`
        : "";
    text(
      frame,
      summaryRect.x,
      summaryRect.y + 2,
      `${spoon.blueprint.model} · tools: ${toolsText}${connText}${schedText}`,
      palette.muted,
      summaryRect,
    );
  } else {
    let sx = text(frame, summaryRect.x, summaryRect.y, "builder", palette.strong, summaryRect);
    text(frame, sx, summaryRect.y, "  ● ready", palette.green, summaryRect);
    text(
      frame,
      summaryRect.x,
      summaryRect.y + 1,
      "Creates, verifies, schedules, and delegates to forged eve agents.",
      palette.second,
      summaryRect,
    );
    const storage = state.status?.storage ?? "local";
    const imsg = state.status?.photon.configured ? "iMessage connected" : "iMessage not configured";
    text(
      frame,
      summaryRect.x,
      summaryRect.y + 2,
      `${state.baseUrl} · storage: ${storage} · ${imsg}`,
      palette.muted,
      summaryRect,
    );
  }

  if (drilledRun) {
    // Level 2: Drilled into a single run -> tight Trace waterfall + wrapped span detail + scrollable Logs
    const spanCount = Math.max(1, drilledRun.spans.length);
    const traceDesired = Math.min(
      Math.max(8, Math.floor(contentRect.rows * 0.55)),
      2 + Math.min(spanCount, 10) + 5,
    );
    const [crumbRect, traceRect, logsRect] = split(
      contentRect,
      "rows",
      [1, traceDesired, -1],
      1,
    );
    if (!crumbRect || !traceRect || !logsRect) return;

    const dur = formatDuration((drilledRun.endedAtMs ?? Date.now()) - drilledRun.startedAtMs);
    let cx = text(frame, crumbRect.x, crumbRect.y, "← sessions / ", palette.muted, crumbRect);
    cx = text(
      frame,
      cx,
      crumbRect.y,
      `${drilledRun.startedAtClock} · ${shortSession(drilledRun.sessionId)}`,
      palette.strong,
      crumbRect,
    );
    text(
      frame,
      cx,
      crumbRect.y,
      ` · ${dur} · "${drilledRun.prompt.slice(0, 40)}"`,
      palette.second,
      crumbRect,
    );

    renderTraceTimeline(frame, traceRect, drilledRun, state, palette);
    renderLogsPanel(frame, logsRect, drilledRun.logs, palette);
    return;
  }

  // Level 1: Sessions / Runs list for this agent
  const titleStyle = state.agentsPane === "runs" ? palette.strong : palette.muted;
  let rx = text(frame, contentRect.x, contentRect.y, "sessions & runs", titleStyle, contentRect);
  text(
    frame,
    rx,
    contentRect.y,
    `  ${agentRuns.length} run${agentRuns.length === 1 ? "" : "s"}`,
    palette.faint,
    contentRect,
  );

  if (agentRuns.length === 0) {
    text(
      frame,
      contentRect.x,
      contentRect.y + 2,
      "No runs yet. Press Enter on this agent to start chatting.",
      palette.faint,
      contentRect,
    );
    return;
  }

  const promptWidth = Math.max(16, contentRect.columns - 44);
  const runItems = agentRuns.map((run) => {
    const dur = formatDuration((run.endedAtMs ?? Date.now()) - run.startedAtMs).padStart(7);
    const dot =
      run.status === "failed" ? "✕" : run.status === "running" ? "◌" : run.status === "paused" ? "⏸" : "●";
    const sourceTag = (run.channel ? run.channel : shortSession(run.sessionId)).slice(0, 8).padEnd(8);
    const promptPreview =
      run.prompt.length > promptWidth
        ? `${run.prompt.slice(0, promptWidth - 1)}…`
        : run.prompt.padEnd(promptWidth);
    const spanCount = `${run.spans.length}sp`.padStart(4);
    return {
      value: run.id,
      label: `${dot} ${run.startedAtClock}  ${sourceTag}  ${promptPreview}  ${dur}  ${spanCount}`,
    };
  });

  if (state.agentsPane === "runs") {
    Listbox.Root(
      frame,
      {
        id: "runs-list",
        label: "Sessions & Runs",
        autoFocus: state.pendingApproval === null,
        items: runItems,
        highlighted: state.selectedRunId,
        onHighlight: (val) => {
          state.selectedRunId = val;
        },
        onValueChange: (val) => {
          state.selectedRunId = val;
          state.drilledRunId = val;
          state.agentsPane = "detail";
          state.selectedSpanIndex = 0;
          frame.animate();
        },
      },
      (root) => {
        Listbox.Content(root, {
          x: contentRect.x,
          y: contentRect.y + 1,
          columns: contentRect.columns,
          rows: Math.max(1, contentRect.rows - 1),
        });
      },
    );
  } else {
    runItems.slice(0, Math.max(1, contentRect.rows - 1)).forEach((item, idx) => {
      const y = contentRect.y + 1 + idx;
      const isSelected = item.value === state.selectedRunId;
      text(
        frame,
        contentRect.x,
        y,
        item.label,
        isSelected ? palette.second : palette.muted,
        contentRect,
      );
    });
  }
}

function renderTraceTimeline(
  frame: Frame,
  rect: Rect,
  run: RunRecord,
  state: StudioState,
  palette: {
    strong: number;
    second: number;
    muted: number;
    faint: number;
    panel: number;
  },
): void {
  const ordered = [...run.spans].sort((a, b) => a.startMs - b.startMs);
  const nowRel = Math.max(1, Date.now() - run.startedAtMs);
  const maxEnd =
    ordered.length > 0
      ? Math.max(...ordered.map((s) => s.endMs ?? nowRel), 50)
      : 50;
  const totalMs = Math.max(50, maxEnd);

  let hx = text(frame, rect.x, rect.y, "trace", palette.muted, rect);
  text(
    frame,
    hx,
    rect.y,
    `  ${formatDuration(totalMs)} · ${ordered.length} span${ordered.length === 1 ? "" : "s"}`,
    palette.faint,
    rect,
  );

  if (ordered.length === 0) {
    text(frame, rect.x, rect.y + 2, "No spans recorded for this run.", palette.faint, rect);
    return;
  }

  const gutter = Math.min(20, Math.max(14, Math.floor(rect.columns * 0.26)));
  const trackCols = Math.max(10, rect.columns - gutter);
  const rulerY = rect.y + 1;

  text(frame, rect.x + gutter, rulerY, "0 ms", palette.faint, rect);
  const midLabel = formatDuration(totalMs / 2);
  if (trackCols > 24) {
    text(
      frame,
      rect.x + gutter + Math.floor(trackCols / 2) - Math.floor(midLabel.length / 2),
      rulerY,
      midLabel,
      palette.faint,
      rect,
    );
  }
  const endLabel = formatDuration(totalMs);
  if (trackCols > endLabel.length + 6) {
    text(frame, rect.x + rect.columns - endLabel.length, rulerY, endLabel, palette.faint, rect);
  }

  const inspectorRows = rect.rows >= 8 ? 4 : rect.rows >= 6 ? 2 : 1;
  const maxSpanRows = Math.max(1, rect.rows - 2 - inspectorRows - 1);
  const visible = ordered.slice(0, maxSpanRows);
  if (state.selectedSpanIndex >= visible.length) {
    state.selectedSpanIndex = Math.max(0, visible.length - 1);
  }

  visible.forEach((span, idx) => {
    const y = rect.y + 2 + idx;
    const isSelected = idx === state.selectedSpanIndex;
    const rowBg = isSelected ? "#1c1c1c" : idx % 2 === 1 ? PANEL : undefined;
    if (rowBg) {
      fill(frame.cells, { x: rect.x, y, columns: rect.columns, rows: 1 }, frame.styles.style({ bg: rowBg }));
    }

    const label = span.name.slice(0, gutter - 2);
    text(
      frame,
      rect.x,
      y,
      label,
      frame.styles.style({ fg: isSelected ? "#ffffff" : SECOND, bg: rowBg, bold: isSelected }),
      rect,
    );

    const relStart = Math.max(0, span.startMs);
    const relEnd = Math.max(relStart + totalMs * 0.015, span.endMs ?? nowRel);
    const startCol = (relStart / totalMs) * trackCols;
    const endCol = Math.min(trackCols, (relEnd / totalMs) * trackCols);
    const color =
      span.status === "failed" || span.status === "rejected"
        ? RED
        : LANE_COLORS[span.kind];

    drawSpanBar(
      frame,
      { x: rect.x + gutter, y, columns: trackCols, rows: 1 },
      startCol,
      endCol,
      { fg: color, bg: rowBg },
    );
  });

  // Multi-line wrapped inspector right below the spans (no dead gap, no 1-line clipping)
  const chosen = visible[state.selectedSpanIndex];
  const inspectorY = rect.y + 2 + visible.length + 1;
  const availRows = Math.max(0, rect.y + rect.rows - inspectorY);
  if (chosen && availRows > 0) {
    const dur = formatDuration((chosen.endMs ?? nowRel) - chosen.startMs);
    const boxRect: Rect = {
      x: rect.x,
      y: inspectorY,
      columns: rect.columns,
      rows: availRows,
    };
    fill(frame.cells, boxRect, frame.styles.style({ fg: FG, bg: PANEL }));
    let ix = text(
      frame,
      boxRect.x + 1,
      boxRect.y,
      chosen.name,
      frame.styles.style({ fg: "#ffffff", bg: PANEL, bold: true }),
      boxRect,
    );
    text(
      frame,
      ix,
      boxRect.y,
      ` · ${dur} · ${chosen.status}`,
      frame.styles.style({ fg: MUTED, bg: PANEL }),
      boxRect,
    );

    if (availRows > 1 && chosen.detail) {
      const wrapped = wrap(chosen.detail, Math.max(12, boxRect.columns - 2));
      const bodyLines = wrapped.slice(0, availRows - 1);
      if (wrapped.length > bodyLines.length || chosen.fullInput || chosen.fullOutput) {
        const hint = "enter for full detail";
        const hx = boxRect.x + boxRect.columns - hint.length - 1;
        if (hx > ix + 20) {
          text(frame, hx, boxRect.y, hint, frame.styles.style({ fg: ACCENT, bg: PANEL }), boxRect);
        }
      }
      bodyLines.forEach((line, idx) => {
        const isLastClipped = idx === bodyLines.length - 1 && wrapped.length > bodyLines.length;
        const shownLine = isLastClipped ? `${line.slice(0, Math.max(0, line.length - 1))}…` : line;
        text(
          frame,
          boxRect.x + 1,
          boxRect.y + 1 + idx,
          shownLine,
          frame.styles.style({ fg: SECOND, bg: PANEL }),
          boxRect,
        );
      });
    }
  }
}

interface WrappedLogRow {
  first: boolean;
  at: string;
  level: LogEntry["level"];
  event: string;
  text: string;
}

function renderLogsPanel(
  frame: Frame,
  rect: Rect,
  logs: LogEntry[],
  palette: {
    muted: number;
    faint: number;
    second: number;
    red: number;
  },
): void {
  const viewRect: Rect = {
    x: rect.x,
    y: rect.y + 1,
    columns: rect.columns,
    rows: Math.max(1, rect.rows - 1),
  };

  // Pre-wrap every log entry so long payloads wrap cleanly across continuation lines
  const eventColW = 24;
  const prefixW = 10 + 7 + eventColW + 2; // time(8+2) + level(5+2) + event(24+2)
  const detailW = Math.max(16, viewRect.columns - prefixW - 2);
  const rows: WrappedLogRow[] = [];

  for (const entry of logs) {
    const pieces = wrap(entry.detail || "", detailW);
    const list = pieces.length > 0 ? pieces : [""];
    list.forEach((piece, idx) => {
      rows.push({
        first: idx === 0,
        at: entry.at,
        level: entry.level,
        event: entry.event,
        text: piece,
      });
    });
  }

  let hx = text(frame, rect.x, rect.y, "logs", palette.muted, rect);
  if (logs.length > 0) {
    const scrollNote = rows.length > viewRect.rows ? " · ↑↓ / wheel to scroll" : "";
    text(
      frame,
      hx,
      rect.y,
      `  ${logs.length} entr${logs.length === 1 ? "y" : "ies"}${scrollNote}`,
      palette.faint,
      rect,
    );
  }

  ScrollArea.Root(
    frame,
    {
      id: "run-logs",
      label: "Run Logs",
      autoFocus: true,
      total: Math.max(1, rows.length),
    },
    (area) =>
      ScrollArea.Viewport(area, viewRect, (vp) => {
        if (rows.length === 0) {
          text(frame, vp.rect.x, vp.rect.y, "No log entries for this run.", palette.faint, vp.rect);
          return;
        }
        const offset = vp.api.offset();
        const shown = rows.slice(offset, offset + vp.rect.rows);
        shown.forEach((row, idx) => {
          const y = vp.rect.y + idx;
          if (row.first) {
            let x = text(frame, vp.rect.x, y, `${row.at}  `, palette.faint, vp.rect);
            const levelStyle =
              row.level === "error"
                ? palette.red
                : row.level === "warn"
                  ? frame.styles.style({ fg: AMBER })
                  : palette.muted;
            x = text(frame, x, y, `${row.level.padEnd(5)}  `, levelStyle, vp.rect);
            const evLabel =
              row.event.length > eventColW
                ? `${row.event.slice(0, eventColW - 1)}…`
                : row.event.padEnd(eventColW);
            x = text(frame, x, y, `${evLabel}  `, palette.second, vp.rect);
            text(frame, x, y, row.text, palette.muted, vp.rect);
          } else {
            text(frame, vp.rect.x + prefixW, y, row.text, palette.muted, vp.rect);
          }
        });
      }),
  );
}

export function handleStudioKey(
  key: Key,
  state: StudioState,
  cb: StudioCallbacks,
): boolean {
  if (matchesShortcut(key, "ctrl+c")) {
    cb.onQuit();
    return true;
  }
  if (matchesShortcut(key, "f1")) {
    state.tab = "chat";
    return true;
  }
  if (matchesShortcut(key, "f2")) {
    state.tab = "agents";
    state.agentsPane = "agents";
    state.drilledRunId = null;
    return true;
  }
  if (matchesShortcut(key, "ctrl+r")) {
    cb.onRefresh();
    return true;
  }
  if (matchesShortcut(key, "ctrl+n")) {
    cb.onNewSession();
    return true;
  }
  if (state.tab === "chat" && !state.pendingApproval) {
    if (matchesShortcut(key, "ctrl+t") || matchesShortcut(key, "ctrl+p")) {
      const targets: Array<string | null> = [null];
      for (const s of state.spoons) targets.push(s.slug);
      if (targets.length > 1) {
        const curIdx = targets.indexOf(state.chatTarget);
        const delta = matchesShortcut(key, "ctrl+p") ? -1 : 1;
        const nextIdx = (curIdx < 0 ? 0 : curIdx + delta + targets.length) % targets.length;
        const nextTarget = targets[nextIdx] ?? null;
        state.inspectedAgent = nextTarget ?? "builder";
        cb.onTargetAgent(nextTarget);
      }
      return true;
    }
    if (state.chatTarget && matchesShortcut(key, "escape")) {
      state.inspectedAgent = "builder";
      cb.onTargetAgent(null);
      return true;
    }
  }

  if (state.tab === "agents" && !state.pendingApproval) {
    const agentRuns = runsForAgent(state, state.inspectedAgent);

    if (state.drilledRunId) {
      if (state.spanModalOpen) {
        if (matchesShortcut(key, "escape")) {
          state.spanModalOpen = false;
          return true;
        }
        return false;
      }
      if (matchesShortcut(key, "enter") || (key.name === "char" && key.text === "i")) {
        state.spanModalOpen = true;
        return true;
      }
      if (matchesShortcut(key, "escape") || matchesShortcut(key, "left")) {
        state.drilledRunId = null;
        state.agentsPane = "runs";
        return true;
      }
      if (key.name === "char" && key.text === "[") {
        state.selectedSpanIndex = Math.max(0, state.selectedSpanIndex - 1);
        return true;
      }
      if (key.name === "char" && key.text === "]") {
        state.selectedSpanIndex = state.selectedSpanIndex + 1;
        return true;
      }
      if (matchesShortcut(key, "up")) {
        state.selectedSpanIndex = Math.max(0, state.selectedSpanIndex - 1);
        return true;
      }
      if (matchesShortcut(key, "down")) {
        state.selectedSpanIndex = state.selectedSpanIndex + 1;
        return true;
      }
      return false;
    }

    if (state.agentsPane === "agents") {
      if (state.pendingDeleteSlug) {
        if (matchesShortcut(key, "escape")) {
          state.pendingDeleteSlug = null;
          return true;
        }
        return false;
      }
      if (
        key.name === "char" &&
        key.text === "d" &&
        !key.ctrl &&
        !key.alt &&
        state.inspectedAgent !== "builder" &&
        cb.onDeleteSpoon
      ) {
        state.pendingDeleteSlug = state.inspectedAgent;
        state.deleteChoice = "cancel";
        return true;
      }
      if (matchesShortcut(key, "right") && agentRuns.length > 0) {
        state.agentsPane = "runs";
        if (!state.selectedRunId && agentRuns[0]) {
          state.selectedRunId = agentRuns[0].id;
        }
        return true;
      }
    } else if (state.agentsPane === "runs") {
      if (matchesShortcut(key, "left") || matchesShortcut(key, "escape")) {
        state.agentsPane = "agents";
        return true;
      }
      if (matchesShortcut(key, "right") && state.selectedRunId) {
        state.drilledRunId = state.selectedRunId;
        state.agentsPane = "detail";
        state.selectedSpanIndex = 0;
        return true;
      }
    }
  }

  return false;
}
