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
import type { ForgeStatus, SpoonRecord, StreamEvent } from "./protocol.ts";

// Monochrome Vercel palette (matches tui-sdk assistant.ts & logs.ts):
// one background, layered greys, one blue accent, green for live, red for errors.
const BG = "#0a0a0a";
const PANEL = "#111111";
const RAISED = "#141414";
const CHIP = "#1c1c1c";
const FG = "#ededed";
const SECOND = "#a1a1a1";
const MUTED = "#6b6b6b";
const FAINT = "#4a4a4a";
const THUMB = "#2a2a2a";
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
  primary: { fg: "#ffffff", bg: BG, bold: true },
  success: { fg: GREEN, bg: BG },
  destructive: { fg: RED, bg: BG },
  muted: { fg: MUTED, bg: BG },
  highlight: { fg: "#ffffff", bg: "#1f1f1f", bold: true },
  selected: { fg: "#ffffff", bg: BG, bold: true },
  code: { fg: "#d6d6d6", bg: CHIP },
  link: { fg: FG, bg: BG, underline: true },
  heading: { fg: "#ffffff", bg: BG, bold: true },
  border: { fg: THUMB, bg: BG },
  match: { fg: BG, bg: FG },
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
  agent: string;
  kind: "turn" | "tool" | "agent" | "approval";
  name: string;
  status: "running" | "completed" | "failed" | "paused" | "rejected";
  startMs: number;
  endMs?: number;
  detail: string;
}

export interface LogEntry {
  id: string;
  at: string;
  agent: string;
  level: "info" | "warn" | "error";
  event: string;
  detail: string;
}

export interface PendingInteraction {
  interactionId: string;
  kind: string;
  prompt: string;
  toolName?: string;
  toolInput?: string;
}

export interface StudioState {
  tab: "chat" | "agents";
  baseUrl: string;
  connection: "connecting" | "connected" | "demo" | "error";
  connectionDetail: string;
  sessionId: string | null;
  status: ForgeStatus | null;
  spoons: SpoonRecord[];
  /** Which agent you are currently talking to in Chat: null means the builder. */
  chatTarget: string | null;
  /** Which agent is highlighted in the Agents tab ("builder" or a spoon slug). */
  inspectedAgent: string;
  /** Selected span index in the Agents trace timeline. */
  selectedSpanIndex: number;
  messages: ChatMessage[];
  streamingParts: Record<string, string>;
  activePartId: string | null;
  draft: string;
  busy: boolean;
  busySince: number;
  runningTool: string | null;
  editedAt: number;
  traceOriginMs: number;
  spans: TraceSpan[];
  logs: LogEntry[];
  pendingApproval: PendingInteraction | null;
  approvalChoice: "approve" | "deny";
  toast: string;
  toastAt: number;
  tokensIn: number;
  tokensOut: number;
}

export interface StudioCallbacks {
  onSend: (prompt: string) => void;
  onApprove: (interactionId: string, decision: "approve" | "deny") => void;
  onTargetAgent: (slug: string | null) => void;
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
  const baseTime = Date.now();
  const demoSpans: TraceSpan[] = options.demo
    ? [
        {
          id: "demo_turn",
          agent: "hn-launch-scout",
          kind: "turn",
          name: "turn",
          status: "completed",
          startMs: 0,
          endMs: 1420,
          detail: "completed",
        },
        {
          id: "demo_forge",
          agent: "hn-launch-scout",
          kind: "tool",
          name: "forge_spoon",
          status: "completed",
          startMs: 110,
          endMs: 580,
          detail: "created hn-launch-scout (11 files)",
        },
        {
          id: "demo_verify",
          agent: "hn-launch-scout",
          kind: "tool",
          name: "verify_spoon",
          status: "completed",
          startMs: 610,
          endMs: 920,
          detail: "all checks passed",
        },
        {
          id: "demo_approve",
          agent: "hn-launch-scout",
          kind: "approval",
          name: "ship_spoon",
          status: "completed",
          startMs: 940,
          endMs: 1380,
          detail: "approved",
        },
      ]
    : [];

  const demoLogs: LogEntry[] = options.demo
    ? [
        {
          id: "dlog1",
          at: nowClock(),
          agent: "hn-launch-scout",
          level: "info",
          event: "forge_spoon",
          detail: "generated blueprint & sandbox files",
        },
        {
          id: "dlog2",
          at: nowClock(),
          agent: "hn-launch-scout",
          level: "info",
          event: "verify_spoon",
          detail: "sandbox syntax checks passed",
        },
        {
          id: "dlog3",
          at: nowClock(),
          agent: "hn-launch-scout",
          level: "info",
          event: "ship_spoon",
          detail: "activated live via spoon_runner",
        },
      ]
    : [];

  return {
    tab: "chat",
    baseUrl: options.baseUrl,
    connection: options.demo ? "demo" : "connecting",
    connectionDetail: options.demo ? "demo" : options.baseUrl,
    sessionId: null,
    status: null,
    spoons,
    chatTarget: null,
    inspectedAgent: spoons[0]?.slug ?? "builder",
    selectedSpanIndex: 0,
    messages: [
      {
        id: "welcome",
        role: "agent",
        sender: "builder",
        at: -10_000,
        body: "Describe an agent to build, or press **Tab** to open **Agents** and talk directly to one you already created.",
      },
    ],
    streamingParts: {},
    activePartId: null,
    draft: "",
    busy: false,
    busySince: 0,
    runningTool: null,
    editedAt: 0,
    traceOriginMs: baseTime,
    spans: demoSpans,
    logs: demoLogs,
    pendingApproval: null,
    approvalChoice: "approve",
    toast: "",
    toastAt: 0,
    tokensIn: 0,
    tokensOut: 0,
  };
}

export function setToast(state: StudioState, message: string): void {
  state.toast = message;
  state.toastAt = Date.now();
}

function pushLog(
  state: StudioState,
  level: LogEntry["level"],
  event: string,
  detail: string,
): void {
  const agent = state.chatTarget ?? "builder";
  state.logs.unshift({
    id: `log_${Date.now()}_${state.logs.length}`,
    at: nowClock(),
    agent,
    level,
    event,
    detail,
  });
  if (state.logs.length > 150) state.logs.pop();
}

export function applyStreamEvent(
  state: StudioState,
  event: StreamEvent,
  onRefreshNeeded?: () => void,
): void {
  const data = event.data;
  const agent = state.chatTarget ?? "builder";
  const now = Date.now();

  switch (event.type) {
    case "turn.started": {
      if (state.spans.length === 0) {
        state.traceOriginMs = now;
      }
      state.busy = true;
      state.busySince = now;
      state.runningTool = null;
      state.spans.unshift({
        id: String(data.turnId ?? `turn_${event.line}`),
        agent,
        kind: "turn",
        name: agent === "builder" ? "builder.turn" : `${agent}.turn`,
        status: "running",
        startMs: Math.max(0, now - state.traceOriginMs),
        detail: "running",
      });
      if (state.spans.length > 80) state.spans.pop();
      pushLog(state, "info", "turn.started", `target=${agent}`);
      break;
    }

    case "content.delta": {
      const partId = String(data.partId ?? "reply");
      const delta = typeof data.delta === "string" ? data.delta : "";
      if (!delta) break;
      state.streamingParts[partId] = (state.streamingParts[partId] ?? "") + delta;
      state.activePartId = partId;
      break;
    }

    case "content.completed": {
      const partId = String(data.partId ?? `part_${event.line}`);
      const phase = String(data.phase ?? "reply");
      const kind = String(data.kind ?? "text");
      const value = typeof data.value === "string" ? data.value : state.streamingParts[partId] ?? "";
      delete state.streamingParts[partId];
      if (state.activePartId === partId) state.activePartId = null;

      if (kind === "text" && value.trim().length > 0 && (phase === "reply" || phase === "narration")) {
        state.messages.push({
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
      const spanAgent = slugFromInput ?? agent;
      state.runningTool = name;
      state.spans.unshift({
        id: callId,
        agent: spanAgent,
        kind: cap?.kind === "agent" || name === "spoon_runner" ? "agent" : "tool",
        name,
        status: "running",
        startMs: Math.max(0, now - state.traceOriginMs),
        detail: summarizeJson(data.input),
      });
      if (state.spans.length > 80) state.spans.pop();
      pushLog(state, "info", name, summarizeJson(data.input) || "started");
      break;
    }

    case "call.settled": {
      const callId = String(data.callId ?? "");
      const outcome = String(data.outcome ?? "completed");
      const span = state.spans.find((s) => s.id === callId);
      if (span) {
        span.status =
          outcome === "failed" ? "failed" : outcome === "rejected" ? "rejected" : "completed";
        span.endMs = Math.max(span.startMs + 1, now - state.traceOriginMs);
        const detail = outcome === "completed" ? summarizeJson(data.output) || "ok" : outcome;
        span.detail = detail;
        if (state.runningTool === span.name) state.runningTool = null;
        pushLog(
          state,
          outcome === "failed" ? "error" : outcome === "rejected" ? "warn" : "info",
          `${span.name} (${formatDuration(span.endMs - span.startMs)})`,
          detail,
        );
        if (
          span.name === "forge_spoon" ||
          span.name === "verify_spoon" ||
          span.name === "ship_spoon" ||
          span.name === "activate_spoon"
        ) {
          onRefreshNeeded?.();
        }
      }
      break;
    }

    case "interaction.opened": {
      const interactionId = String(data.interactionId ?? "");
      const req = (data.request as Record<string, unknown>) ?? {};
      const kind = String(req.kind ?? "approval");
      const prompt = String(
        req.prompt ?? req.question ?? `Approve ${String(req.toolName ?? "action")}?`,
      );
      state.pendingApproval = {
        interactionId,
        kind,
        prompt,
        toolName: typeof req.toolName === "string" ? req.toolName : undefined,
        toolInput: req.toolInput !== undefined ? summarizeJson(req.toolInput) : undefined,
      };
      state.approvalChoice = "approve";
      state.spans.unshift({
        id: interactionId || `hitl_${event.line}`,
        agent,
        kind: "approval",
        name: String(req.toolName ?? "approval"),
        status: "paused",
        startMs: Math.max(0, now - state.traceOriginMs),
        detail: prompt,
      });
      pushLog(state, "warn", "approval.opened", prompt);
      break;
    }

    case "interaction.settled": {
      const interactionId = String(data.interactionId ?? "");
      const outcome = String(data.outcome ?? "answered");
      if (state.pendingApproval?.interactionId === interactionId) {
        state.pendingApproval = null;
      }
      const span = state.spans.find((s) => s.id === interactionId);
      if (span) {
        span.status = outcome === "denied" ? "rejected" : "completed";
        span.endMs = Math.max(span.startMs + 1, now - state.traceOriginMs);
        span.detail = outcome;
      }
      pushLog(state, outcome === "denied" ? "warn" : "info", "approval.settled", outcome);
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
      state.busy = false;
      state.runningTool = null;

      const span = state.spans.find((s) => s.id === turnId);
      if (span) {
        span.status = isFailure ? "failed" : "completed";
        span.endMs = Math.max(span.startMs + 1, now - state.traceOriginMs);
        span.detail = errMsg ? errMsg.slice(0, 72) : outcome;
      }
      if (isFailure) {
        const hint =
          errObj && typeof errObj.hint === "string" ? `\n\n${errObj.hint}` : "";
        state.messages.push({
          id: `turn_err_${event.line}_${now}`,
          role: "error",
          sender: "error",
          at: now,
          body: `${errMsg || "Turn failed."}${hint}`,
        });
        pushLog(state, "error", "turn.failed", errMsg || outcome);
      } else {
        pushLog(state, "info", "turn.settled", outcome);
      }
      onRefreshNeeded?.();
      break;
    }

    case "session.ended": {
      const outcome = String(data.outcome ?? "completed");
      const errObj = data.error as Record<string, unknown> | undefined;
      if (outcome === "failed" || errObj) {
        state.busy = false;
        state.runningTool = null;
        const msg =
          errObj && typeof errObj.message === "string"
            ? errObj.message
            : "Session ended with an error.";
        state.messages.push({
          id: `sess_err_${event.line}_${now}`,
          role: "error",
          sender: "error",
          at: now,
          body: msg,
        });
        pushLog(state, "error", "session.ended", msg);
      }
      break;
    }
  }
}

function summarizeJson(value: unknown): string {
  if (value === undefined || value === null) return "";
  try {
    const raw = typeof value === "string" ? value : JSON.stringify(value);
    return raw.length > 76 ? `${raw.slice(0, 73)}…` : raw;
  } catch {
    return "";
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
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
      line: inCode[idx] === true ? [{ text: line[1]?.text ?? "", style: frame.styles.style({ fg: FG, bg: PANEL }) }] : here ? [] : line,
      code: here,
    });
  });
  if (rows[rows.length - 1]?.code === true) rows.push({ line: [], code: true });
  return rows;
}

function buildChatRows(frame: Frame, state: StudioState, width: number): RenderedRow[] {
  const styles = frame.styles;
  const muted = styles.style({ fg: MUTED, bg: BG });
  const accent = styles.style({ fg: ACCENT, bg: BG, bold: true });
  const red = styles.style({ fg: RED, bg: BG });
  const plain = styles.style({ fg: FG, bg: BG });
  const rows: RenderedRow[] = [];
  const safeWidth = Math.max(16, width);

  for (const msg of state.messages) {
    if (msg.role === "you") {
      rows.push({ line: [{ text: "you", style: muted }], code: false });
      const shown = easeOut(Math.max(0, Math.min(1, (Date.now() - msg.at) / 180)));
      const bodyStyle = styles.style({ fg: mixHex(MUTED, FG, shown), bg: BG });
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

  if (state.busy) {
    const responder = state.chatTarget ?? "builder";
    const isForged = responder !== "builder";
    rows.push({
      line: [{ text: responder, style: isForged ? accent : muted }],
      code: false,
    });

    if (state.activePartId && state.streamingParts[state.activePartId]) {
      rows.push(...markdownRows(frame, state.streamingParts[state.activePartId] ?? "", safeWidth));
    } else if (state.runningTool) {
      rows.push({
        line: [
          { text: "· ", style: styles.style({ fg: ACCENT, bg: BG }) },
          { text: state.runningTool, style: plain },
        ],
        code: false,
      });
    } else {
      // Shimmer "Thinking" from tui-sdk assistant.ts
      const word = "Thinking";
      const elapsed = Math.max(0, Date.now() - state.busySince);
      const pos = ((elapsed / 900) % 1) * (word.length + 8) - 4;
      const shimmer: Line = [];
      for (let i = 0; i < word.length; i++) {
        const near = Math.max(0, 1 - Math.abs(i - pos) / 4);
        const lit = near * near * (3 - 2 * near);
        shimmer.push({
          text: word.charAt(i),
          style: styles.style({ fg: mixHex(MUTED, FG, lit), bg: BG }),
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
  const base = styles.style({ fg: FG, bg: BG });
  const strong = styles.style({ fg: "#ffffff", bg: BG, bold: true });
  const second = styles.style({ fg: SECOND, bg: BG });
  const muted = styles.style({ fg: MUTED, bg: BG });
  const faint = styles.style({ fg: FAINT, bg: BG });
  const accent = styles.style({ fg: ACCENT, bg: BG, bold: true });
  const green = styles.style({ fg: GREEN, bg: BG });
  const red = styles.style({ fg: RED, bg: BG });
  const raised = styles.style({ fg: FG, bg: RAISED });
  const raisedMuted = styles.style({ fg: MUTED, bg: RAISED });
  const panel = styles.style({ fg: FG, bg: PANEL });

  fill(frame.cells, frame.rect, base);

  if (state.busy || (state.toast && Date.now() - state.toastAt < 3000)) {
    frame.animate();
  }

  const columns = frame.rect.columns;
  const rows = frame.rect.rows;
  const margin = 2;
  const width = Math.max(20, columns - margin * 2);

  // Header row (y = 1) — clean, minimal, unmistakable active target
  let hx = text(frame, margin, 1, "forging spoons", strong);
  hx += 3;

  const chatLabel = "Chat";
  const agentsLabel =
    state.spoons.length > 0 ? `Agents (${state.spoons.length})` : "Agents";

  text(frame, hx, 1, chatLabel, state.tab === "chat" ? strong : muted);
  const agentsX = hx + chatLabel.length + 3;
  text(frame, agentsX, 1, agentsLabel, state.tab === "agents" ? strong : muted);

  // Right side of header: active chat target + connection status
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

  // Body area: y = 3 .. rows - 2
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
    // Focus sentinel for Tab → Agents (and clickable label in header)
    Button.Root(
      frame,
      {
        id: "tab-to-agents",
        label: agentsLabel,
        onFocus: () => {
          state.tab = "agents";
          frame.animate();
        },
        onPress: () => {
          state.tab = "agents";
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
    // Focus sentinel for Tab → Chat (and clickable label in header)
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
    fx = text(frame, fx, footerY, "enter", muted);
    fx = text(frame, fx, footerY, " send   ", faint);
    if (state.chatTarget) {
      fx = text(frame, fx, footerY, "esc", muted);
      fx = text(frame, fx, footerY, " back to builder   ", faint);
    }
    fx = text(frame, fx, footerY, "ctrl+c", muted);
    text(frame, fx, footerY, " quit", faint);
  } else {
    let fx = text(frame, margin, footerY, "tab", muted);
    fx = text(frame, fx, footerY, " chat   ", faint);
    fx = text(frame, fx, footerY, "enter", muted);
    fx = text(frame, fx, footerY, " chat with agent   ", faint);
    fx = text(frame, fx, footerY, "[ ]", muted);
    fx = text(frame, fx, footerY, " inspect span   ", faint);
    fx = text(frame, fx, footerY, "ctrl+c", muted);
    text(frame, fx, footerY, " quit", faint);
  }

  if (state.tokensIn + state.tokensOut > 0 && columns > 68) {
    const tok = `${state.tokensIn + state.tokensOut} tokens`;
    text(frame, columns - margin - tok.length, footerY, tok, faint);
  }

  // HITL Approval Dialog
  const approval = state.pendingApproval;
  Dialog.Root(
    frame,
    {
      id: "hitl-approval",
      open: approval !== null,
      title: " Approval required ",
      onOpenChange: (open) => {
        if (!open && state.pendingApproval) {
          const id = state.pendingApproval.interactionId;
          state.pendingApproval = null;
          cb.onApprove(id, "deny");
        }
      },
    },
    (root) => {
      const boxW = Math.min(60, Math.max(36, columns - 6));
      Dialog.Content(root, center(frame.rect, boxW, 11), (content) => {
        if (!approval) return;
        const inner: Rect = {
          x: content.rect.x + 1,
          y: content.rect.y,
          columns: Math.max(10, content.rect.columns - 2),
          rows: content.rect.rows,
        };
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
        text(frame, inner.x, inner.y + 7, "enter confirms · esc denies · or 👍 / 👎 on iMessage", faint, inner);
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
      value: state.draft,
      onValueChange: (value) => {
        state.draft = value;
        state.editedAt = Date.now();
      },
      onSubmit: (value) => {
        const trimmed = value.trim();
        if (!trimmed) return;
        state.draft = "";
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

      if (state.draft.length === 0) {
        const placeholder = state.chatTarget
          ? `Message ${state.chatTarget} (esc to return to builder)`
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

  text(frame, listCol.x, listCol.y, "agents", palette.muted);
  Listbox.Root(
    frame,
    {
      id: "agents-list",
      label: "Agents",
      autoFocus: state.pendingApproval === null,
      items,
      highlighted: state.inspectedAgent,
      onHighlight: (val) => {
        state.inspectedAgent = val;
        state.selectedSpanIndex = 0;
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

  // Right pane: summary header + trace timeline + logs
  const spoon =
    state.inspectedAgent === "builder"
      ? null
      : (state.spoons.find((s) => s.slug === state.inspectedAgent) ?? null);

  const [summaryRect, traceRect, logsRect] = split(detailCol, "rows", [3, -1, -1], 1);
  if (!summaryRect || !traceRect || !logsRect) return;

  // Summary (2 clean lines)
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
    const schedText =
      spoon.blueprint.schedules.length > 0
        ? ` · schedule ${spoon.blueprint.schedules[0]!.cron}`
        : "";
    text(
      frame,
      summaryRect.x,
      summaryRect.y + 2,
      `${spoon.blueprint.model} · tools: ${toolsText}${schedText}`,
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

  // Trace timeline (modeled on tui-sdk trace.ts + shared/span.ts)
  const agentSpans =
    state.inspectedAgent === "builder"
      ? state.spans
      : state.spans.filter((s) => s.agent === state.inspectedAgent);

  renderTraceTimeline(frame, traceRect, agentSpans, state, palette);

  // Logs stream (modeled on tui-sdk logs.ts)
  const agentLogs =
    state.inspectedAgent === "builder"
      ? state.logs
      : state.logs.filter((l) => l.agent === state.inspectedAgent);

  renderLogsPanel(frame, logsRect, agentLogs, palette);
}

function renderTraceTimeline(
  frame: Frame,
  rect: Rect,
  spans: TraceSpan[],
  state: StudioState,
  palette: {
    strong: number;
    second: number;
    muted: number;
    faint: number;
    panel: number;
  },
): void {
  const ordered = [...spans].sort((a, b) => a.startMs - b.startMs);
  const minStart = ordered.length > 0 ? Math.min(...ordered.map((s) => s.startMs)) : 0;
  const nowRel = Math.max(1, Date.now() - state.traceOriginMs);
  const maxEnd =
    ordered.length > 0
      ? Math.max(...ordered.map((s) => s.endMs ?? nowRel), minStart + 50)
      : 1000;
  const totalMs = Math.max(50, maxEnd - minStart);

  let hx = text(frame, rect.x, rect.y, "trace", palette.muted, rect);
  if (ordered.length > 0) {
    text(
      frame,
      hx,
      rect.y,
      `  ${formatDuration(totalMs)} · ${ordered.length} span${ordered.length === 1 ? "" : "s"}`,
      palette.faint,
      rect,
    );
  }

  if (ordered.length === 0) {
    text(
      frame,
      rect.x,
      rect.y + 2,
      "No spans yet. Send a message to see live turn and tool traces.",
      palette.faint,
      rect,
    );
    return;
  }

  const gutter = Math.min(18, Math.max(12, Math.floor(rect.columns * 0.25)));
  const trackCols = Math.max(10, rect.columns - gutter);
  const rulerY = rect.y + 1;

  // Time ruler ticks (0 ms, midpoint, end)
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

  const maxRows = Math.max(1, rect.rows - 3);
  const visible = ordered.slice(-maxRows);
  if (state.selectedSpanIndex >= visible.length) {
    state.selectedSpanIndex = Math.max(0, visible.length - 1);
  }

  visible.forEach((span, idx) => {
    const y = rect.y + 2 + idx;
    const isSelected = idx === state.selectedSpanIndex;
    const rowBg = isSelected ? "#181818" : idx % 2 === 0 ? BG : PANEL;
    fill(frame.cells, { x: rect.x, y, columns: rect.columns, rows: 1 }, frame.styles.style({ bg: rowBg }));

    const label = span.name.slice(0, gutter - 2);
    text(
      frame,
      rect.x,
      y,
      label,
      frame.styles.style({ fg: isSelected ? "#ffffff" : SECOND, bg: rowBg, bold: isSelected }),
      rect,
    );

    const relStart = Math.max(0, span.startMs - minStart);
    const relEnd = Math.max(relStart + totalMs * 0.015, (span.endMs ?? nowRel) - minStart);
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

  // Selected span detail line at bottom of trace pane
  const chosen = visible[state.selectedSpanIndex];
  if (chosen && rect.rows >= 4) {
    const dur = formatDuration((chosen.endMs ?? nowRel) - chosen.startMs);
    const detailY = rect.y + rect.rows - 1;
    const summary = `${chosen.name} · ${dur} · ${chosen.status}${chosen.detail ? ` · ${chosen.detail}` : ""}`;
    text(frame, rect.x, detailY, summary, palette.second, rect);
  }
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
  text(frame, rect.x, rect.y, "logs", palette.muted, rect);
  if (logs.length === 0) {
    text(frame, rect.x, rect.y + 2, "No log entries yet.", palette.faint, rect);
    return;
  }

  const maxRows = Math.max(1, rect.rows - 1);
  const shown = logs.slice(0, maxRows);
  shown.forEach((entry, idx) => {
    const y = rect.y + 1 + idx;
    let x = text(frame, rect.x, y, `${entry.at}  `, palette.faint, rect);
    const levelStyle =
      entry.level === "error"
        ? palette.red
        : entry.level === "warn"
          ? frame.styles.style({ fg: AMBER, bg: BG })
          : palette.muted;
    x = text(frame, x, y, `${entry.level.padEnd(5)}  `, levelStyle, rect);
    x = text(frame, x, y, `${entry.event.slice(0, 22).padEnd(22)}  `, palette.second, rect);
    text(frame, x, y, entry.detail, palette.muted, rect);
  });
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
  if (state.tab === "chat" && state.chatTarget && !state.pendingApproval && matchesShortcut(key, "escape")) {
    cb.onTargetAgent(null);
    return true;
  }
  if (state.tab === "agents" && !state.pendingApproval && key.name === "char") {
    if (key.text === "[") {
      state.selectedSpanIndex = Math.max(0, state.selectedSpanIndex - 1);
      return true;
    }
    if (key.text === "]") {
      state.selectedSpanIndex = state.selectedSpanIndex + 1;
      return true;
    }
  }

  return false;
}
