import {
  center,
  createMarkdown,
  defaultTheme,
  Dialog,
  drawBox,
  drawLines,
  drawMeter,
  fill,
  type Frame,
  type Key,
  type Line,
  Listbox,
  matchesShortcut,
  ScrollArea,
  split,
  Table,
  Tabs,
  Textarea,
  text,
  type Theme,
  wrap,
} from "tui";
import type { ForgeStatus, SpoonRecord, StreamEvent } from "./protocol.ts";

const BG = "#0a0a0a";
const PANEL = "#121212";
const RAISED = "#181818";
const CHIP = "#202020";
const FG = "#ededed";
const SECOND = "#a1a1a1";
const MUTED = "#6b6b6b";
const BORDER = "#2c2c2c";
const AMBER = "#f5a623";
const EMBER = "#ff7b3a";
const BLUE = "#3291ff";
const GREEN = "#3ecf8e";
const RED = "#ff6166";

export const FORGE_THEME: Theme = {
  ...defaultTheme,
  primary: { fg: AMBER, bg: BG, bold: true },
  success: { fg: GREEN, bg: BG },
  destructive: { fg: RED, bg: BG },
  muted: { fg: MUTED, bg: BG },
  highlight: { fg: "#ffffff", bg: "#242424", bold: true },
  selected: { fg: AMBER, bg: BG, bold: true },
  code: { fg: "#e2e2e2", bg: CHIP },
  link: { fg: BLUE, bg: BG, underline: true },
  heading: { fg: "#ffffff", bg: BG, bold: true },
  border: { fg: BORDER, bg: BG },
  match: { fg: BG, bg: AMBER },
};

export interface ChatMessage {
  id: string;
  role: "you" | "blacksmith" | "system";
  body: string;
  at: string;
}

export interface TraceSpan {
  id: string;
  kind: "tool" | "turn" | "task" | "approval";
  name: string;
  status: "running" | "completed" | "failed" | "paused" | "rejected";
  startedAt: number;
  durationMs?: number;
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
  tab: "forge" | "spoons" | "trace";
  baseUrl: string;
  connection: "connecting" | "connected" | "demo" | "error";
  connectionDetail: string;
  sessionId: string | null;
  status: ForgeStatus | null;
  spoons: SpoonRecord[];
  activeSlug: string | null;
  selectedSlug: string;
  selectedFile: string;
  messages: ChatMessage[];
  streamingParts: Record<string, string>;
  activePartId: string | null;
  draft: string;
  busy: boolean;
  activityText: string;
  spans: TraceSpan[];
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
  onActivateSpoon: (slug: string) => void;
  onRefresh: () => void;
  onNewSession: () => void;
  onQuit: () => void;
}

export const QUICK_PROMPTS = [
  {
    key: "1",
    label: "HN Launch Scout (iMsg)",
    prompt:
      "Forge me an eve agent called hn-launch-scout that fetches top Hacker News stories for AI & Vercel launches, supports Photon iMessage with tapback approvals, and has a daily 8am schedule. Verify it and ask me to ship it.",
  },
  {
    key: "2",
    label: "Site Uptime Sentinel",
    prompt:
      "Forge me an eve agent called uptime-sentinel with a check_endpoint tool that checks HTTP status and latency for any URL, verifies it in the sandbox, and asks me to ship it locally.",
  },
  {
    key: "3",
    label: "GitHub Release Brief",
    prompt:
      "Forge me an eve agent called release-brief that fetches the latest GitHub releases for any owner/repo and summarizes breaking changes. Verify it and ask for approval to ship.",
  },
];

const STATUS_COLORS: Record<string, `#${string}`> = {
  live: GREEN,
  deployed: BLUE,
  shipped: GREEN,
  verified: AMBER,
  draft: MUTED,
};

const SPAN_COLORS: Record<TraceSpan["status"], `#${string}`> = {
  running: AMBER,
  completed: GREEN,
  failed: RED,
  paused: BLUE,
  rejected: RED,
};

const SPARKS = ["✦", "✧", "⋆", "∗", "⚒", "✧"];

export function createStudioState(options: {
  baseUrl: string;
  demo?: boolean;
  initialSpoons?: SpoonRecord[];
}): StudioState {
  const spoons = options.initialSpoons ?? [];
  const first = spoons[0];
  return {
    tab: "forge",
    baseUrl: options.baseUrl,
    connection: options.demo ? "demo" : "connecting",
    connectionDetail: options.demo ? "Offline showcase mode" : `Connecting to ${options.baseUrl}`,
    sessionId: null,
    status: null,
    spoons,
    activeSlug: first?.slug ?? null,
    selectedSlug: first?.slug ?? "",
    selectedFile: first?.files[0]?.path ?? "",
    messages: [
      {
        id: "welcome",
        role: "blacksmith",
        at: new Date().toISOString(),
        body: [
          "## Welcome to **Forging Spoons**",
          "",
          "Tell me what kind of Vercel `eve` agent you want — I'll **forge** its files, **verify** it inside a Sandbox, pause for your **approval** (here or via Photon iMessage 👍 tapback), and **ship** it.",
          "",
          "Try pressing **`Ctrl+1`** for an instant starter prompt, or type your own below.",
        ].join("\n"),
      },
    ],
    streamingParts: {},
    activePartId: null,
    draft: "",
    busy: false,
    activityText: "Idle — anvil ready",
    spans: [],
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

export function applyStreamEvent(
  state: StudioState,
  event: StreamEvent,
  onSpillRefresh?: () => void,
): void {
  const data = event.data;

  switch (event.type) {
    case "turn.started": {
      state.busy = true;
      state.activityText = "Blacksmith is thinking…";
      state.spans.unshift({
        id: String(data.turnId ?? `turn_${event.line}`),
        kind: "turn",
        name: "Blacksmith turn",
        status: "running",
        startedAt: Date.now(),
        detail: "Reasoning & planning",
      });
      if (state.spans.length > 60) state.spans.pop();
      break;
    }

    case "content.delta": {
      const partId = String(data.partId ?? "reply");
      const delta = typeof data.delta === "string" ? data.delta : "";
      if (!delta) break;
      state.streamingParts[partId] = (state.streamingParts[partId] ?? "") + delta;
      state.activePartId = partId;
      state.activityText = "Streaming reply…";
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
          role: "blacksmith",
          body: value.trim(),
          at: event.at,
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
      state.activityText = `Running ${name}…`;
      state.spans.unshift({
        id: callId,
        kind: cap?.kind === "agent" ? "task" : "tool",
        name,
        status: "running",
        startedAt: Date.now(),
        detail: summarizeJson(data.input),
      });
      if (state.spans.length > 60) state.spans.pop();
      break;
    }

    case "call.settled": {
      const callId = String(data.callId ?? "");
      const outcome = String(data.outcome ?? "completed");
      const span = state.spans.find((s) => s.id === callId);
      if (span) {
        span.status =
          outcome === "failed" ? "failed" : outcome === "rejected" ? "rejected" : "completed";
        span.durationMs = Date.now() - span.startedAt;
        if (outcome === "completed") {
          span.detail = summarizeJson(data.output) || span.detail;
        } else {
          span.detail = outcome;
        }
        if (
          span.name === "forge_spoon" ||
          span.name === "verify_spoon" ||
          span.name === "ship_spoon" ||
          span.name === "activate_spoon"
        ) {
          onSpillRefresh?.();
        }
      }
      break;
    }

    case "interaction.opened": {
      const interactionId = String(data.interactionId ?? "");
      const req = (data.request as Record<string, unknown>) ?? {};
      const kind = String(req.kind ?? "approval");
      const prompt = String(
        req.prompt ?? req.question ?? `Approve ${String(req.toolName ?? "tool call")}?`,
      );
      state.pendingApproval = {
        interactionId,
        kind,
        prompt,
        toolName: typeof req.toolName === "string" ? req.toolName : undefined,
        toolInput: req.toolInput !== undefined ? summarizeJson(req.toolInput) : undefined,
      };
      state.approvalChoice = "approve";
      state.activityText = "Paused — awaiting human approval";
      state.spans.unshift({
        id: interactionId || `hitl_${event.line}`,
        kind: "approval",
        name: String(req.toolName ?? "HITL Approval"),
        status: "paused",
        startedAt: Date.now(),
        detail: prompt,
      });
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
        span.durationMs = Date.now() - span.startedAt;
        span.detail = outcome;
      }
      state.activityText = `Approval ${outcome} — resuming…`;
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
      state.activityText = isFailure
        ? "Turn failed — see transcript"
        : "Idle — anvil ready";
      const span = state.spans.find((s) => s.id === turnId);
      if (span) {
        span.status = isFailure ? "failed" : "completed";
        span.durationMs = Date.now() - span.startedAt;
        span.detail = errMsg ? errMsg.slice(0, 72) : outcome;
      }
      if (isFailure) {
        const hint =
          errObj && typeof errObj.hint === "string" ? `\n\nHint: ${errObj.hint}` : "";
        state.messages.push({
          id: `turn_err_${event.line}_${Date.now()}`,
          role: "system",
          at: event.at,
          body: `**Turn failed (${outcome}):** ${errMsg || "Check server logs for details."}${hint}`,
        });
      }
      onSpillRefresh?.();
      break;
    }

    case "session.ended": {
      const outcome = String(data.outcome ?? "completed");
      const errObj = data.error as Record<string, unknown> | undefined;
      if (outcome === "failed" || errObj) {
        state.busy = false;
        const msg =
          errObj && typeof errObj.message === "string"
            ? errObj.message
            : "Session ended with an error.";
        state.activityText = "Session failed";
        state.messages.push({
          id: `sess_err_${event.line}_${Date.now()}`,
          role: "system",
          at: event.at,
          body: `**Session error:** ${msg}`,
        });
      }
      break;
    }
  }
}

function summarizeJson(value: unknown): string {
  if (value === undefined || value === null) return "";
  try {
    const raw = typeof value === "string" ? value : JSON.stringify(value);
    return raw.length > 72 ? `${raw.slice(0, 69)}…` : raw;
  } catch {
    return "";
  }
}

function formatDuration(ms?: number): string {
  if (ms === undefined) return "…";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

let cachedMd: ReturnType<typeof createMarkdown> | null = null;

function buildTranscriptLines(frame: Frame, state: StudioState, width: number): Line[] {
  const md = cachedMd ?? createMarkdown(frame.styles, FORGE_THEME);
  cachedMd = md;

  const youTag = frame.styles.style({ fg: BLUE, bg: BG, bold: true });
  const smithTag = frame.styles.style({ fg: AMBER, bg: BG, bold: true });
  const sysTag = frame.styles.style({ fg: MUTED, bg: BG });
  const textStyle = frame.styles.style({ fg: FG, bg: BG });

  const lines: Line[] = [];
  const safeWidth = Math.max(16, width);

  for (const msg of state.messages) {
    if (msg.role === "you") {
      lines.push([{ text: "YOU", style: youTag }]);
    } else if (msg.role === "blacksmith") {
      lines.push([{ text: "⚒ BLACKSMITH", style: smithTag }]);
    } else {
      lines.push([{ text: "· SYSTEM", style: sysTag }]);
    }

    if (msg.role === "you") {
      for (const rawLine of msg.body.split("\n")) {
        const wrapped = wrap(rawLine, safeWidth);
        for (const piece of wrapped.length > 0 ? wrapped : [""]) {
          lines.push([{ text: piece, style: textStyle }]);
        }
      }
    } else {
      for (const rendered of md.lines(msg.body, safeWidth)) {
        lines.push(rendered);
      }
    }
    lines.push([]);
  }

  if (state.activePartId && state.streamingParts[state.activePartId]) {
    const partial = state.streamingParts[state.activePartId] ?? "";
    lines.push([{ text: "⚒ BLACKSMITH · streaming", style: smithTag }]);
    for (const rendered of md.lines(partial, safeWidth)) {
      lines.push(rendered);
    }
    lines.push([]);
  }

  return lines;
}

export function renderStudio(frame: Frame, state: StudioState, cb: StudioCallbacks): void {
  const styles = frame.styles;
  const base = styles.style({ fg: FG, bg: BG });
  const muted = styles.style({ fg: MUTED, bg: BG });
  const second = styles.style({ fg: SECOND, bg: BG });
  const panelStyle = styles.style({ fg: FG, bg: PANEL });
  const raised = styles.style({ fg: FG, bg: RAISED });
  const amberBold = styles.style({ fg: AMBER, bg: BG, bold: true });
  const emberStyle = styles.style({ fg: EMBER, bg: BG, bold: true });
  const greenStyle = styles.style({ fg: GREEN, bg: BG });
  const blueStyle = styles.style({ fg: BLUE, bg: BG });
  const redStyle = styles.style({ fg: RED, bg: BG });

  fill(frame.cells, frame.rect, base);

  const [headerRect, navRect, ruleRect, mainRect, footerRect] = split(frame.rect, "rows", [
    1,
    1,
    1,
    -1,
    1,
  ]);
  if (!headerRect || !navRect || !ruleRect || !mainRect || !footerRect) return;

  // Header bar with live spark indicator
  const spark = state.busy
    ? SPARKS[Math.floor((frame.time / 120) % SPARKS.length)] ?? "⚒"
    : "⚒";
  if (state.busy || (state.toast && Date.now() - state.toastAt < 3500)) {
    frame.animate();
  }

  let hx = text(frame, 1, headerRect.y, `${spark} `, state.busy ? emberStyle : amberBold);
  hx = text(frame, hx, headerRect.y, "FORGING SPOONS", amberBold);
  hx = text(frame, hx, headerRect.y, "  eve meta-agent studio", muted);

  const connDot =
    state.connection === "connected"
      ? { label: `● ${state.status?.runtime === "vercel" ? "VERCEL" : "LOCAL"}`, style: greenStyle }
      : state.connection === "demo"
        ? { label: "● DEMO", style: amberBold }
        : state.connection === "error"
          ? { label: "● OFFLINE", style: redStyle }
          : { label: "◌ CONNECTING", style: blueStyle };

  const photonLabel = state.status?.photon.configured ? "iMessage: ON" : "iMessage: setup";
  const rightMeta = `${connDot.label}  ·  ${photonLabel}  ·  ${state.spoons.length} spoon${state.spoons.length === 1 ? "" : "s"}`;
  const rx = Math.max(hx + 2, frame.rect.columns - rightMeta.length - 1);
  if (rx + connDot.label.length < frame.rect.columns) {
    let cur = text(frame, rx, headerRect.y, connDot.label, connDot.style, headerRect);
    cur = text(frame, cur, headerRect.y, "  ·  ", muted, headerRect);
    cur = text(
      frame,
      cur,
      headerRect.y,
      photonLabel,
      state.status?.photon.configured ? greenStyle : muted,
      headerRect,
    );
    text(
      frame,
      cur,
      headerRect.y,
      `  ·  ${state.spoons.length} spoon${state.spoons.length === 1 ? "" : "s"}`,
      second,
      headerRect,
    );
  }

  // Tabs row
  Tabs.Root(
    frame,
    {
      id: "studio-tabs",
      label: "Views",
      value: state.tab,
      items: [
        { value: "forge", label: "1 Forge" },
        { value: "spoons", label: `2 Spoons (${state.spoons.length})` },
        { value: "trace", label: `3 Trace (${state.spans.length})` },
      ],
      onValueChange: (val) => {
        if (val === "forge" || val === "spoons" || val === "trace") {
          state.tab = val;
        }
      },
    },
    (root) => {
      Tabs.List(root, { x: 1, y: navRect.y, columns: Math.min(52, frame.rect.columns - 2), rows: 1 });
    },
  );

  // Activity status on the right of tabs row
  const actText = state.activityText.slice(0, Math.max(0, frame.rect.columns - 56));
  if (actText.length > 0 && frame.rect.columns > 60) {
    text(
      frame,
      frame.rect.columns - actText.length - 1,
      navRect.y,
      actText,
      state.pendingApproval ? blueStyle : state.busy ? emberStyle : muted,
      navRect,
    );
  }

  text(frame, 0, ruleRect.y, "─".repeat(frame.rect.columns), styles.style({ fg: BORDER, bg: BG }));

  // Render active tab
  if (state.tab === "forge") {
    renderForgeTab(frame, mainRect, state, cb, {
      muted,
      second,
      panelStyle,
      raised,
      amberBold,
      greenStyle,
      blueStyle,
    });
  } else if (state.tab === "spoons") {
    renderSpoonsTab(frame, mainRect, state, cb, {
      muted,
      second,
      panelStyle,
      amberBold,
      greenStyle,
      blueStyle,
      redStyle,
    });
  } else {
    renderTraceTab(frame, mainRect, state, {
      muted,
      second,
      panelStyle,
      amberBold,
      greenStyle,
      blueStyle,
    });
  }

  // Footer bar
  if (state.toast && Date.now() - state.toastAt < 3500) {
    text(frame, 1, footerRect.y, `✓ ${state.toast}`, greenStyle, footerRect);
  } else {
    const hints =
      state.tab === "forge"
        ? "enter send · ctrl+1..3 starter · F1/F2/F3 tabs · ctrl+r refresh · ctrl+c quit"
        : state.tab === "spoons"
          ? "↑↓ select · enter activate · ctrl+t test-drive · F1/F2/F3 tabs · ctrl+r refresh · ctrl+c quit"
          : "↑↓ inspect spans · F1/F2/F3 tabs · ctrl+r refresh · ctrl+c quit";
    text(frame, 1, footerRect.y, hints, muted, footerRect);
  }

  if (state.tokensIn + state.tokensOut > 0 && frame.rect.columns > 72) {
    const tok = `tokens ${state.tokensIn}→${state.tokensOut}`;
    text(frame, frame.rect.columns - tok.length - 1, footerRect.y, tok, muted, footerRect);
  }

  // HITL Approval Dialog overlay
  const approval = state.pendingApproval;
  Dialog.Root(
    frame,
    {
      id: "hitl-approval",
      open: approval !== null,
      title: " ⚒ Human Approval Required ",
      onOpenChange: (open) => {
        if (!open && state.pendingApproval) {
          const id = state.pendingApproval.interactionId;
          state.pendingApproval = null;
          cb.onApprove(id, "deny");
        }
      },
    },
    (root) => {
      const boxWidth = Math.min(64, Math.max(36, frame.rect.columns - 4));
      const boxHeight = 12;
      Dialog.Content(root, center(frame.rect, boxWidth, boxHeight), (content) => {
        if (!approval) return;
        const inner = {
          x: content.rect.x + 1,
          y: content.rect.y,
          columns: Math.max(10, content.rect.columns - 2),
          rows: content.rect.rows,
        };
        text(
          frame,
          inner.x,
          inner.y,
          approval.toolName ? `Tool: ${approval.toolName}` : `Kind: ${approval.kind}`,
          amberBold,
          inner,
        );
        text(frame, inner.x, inner.y + 1, approval.prompt, base, inner);
        if (approval.toolInput) {
          text(frame, inner.x, inner.y + 2, approval.toolInput, muted, inner);
        }
        text(
          frame,
          inner.x,
          inner.y + 4,
          "Approve here or tap 👍 / 👎 on Photon iMessage:",
          second,
          inner,
        );
        Listbox.Root(
          frame,
          {
            id: "approval-options",
            label: "Approval Decision",
            autoFocus: true,
            items: [
              { value: "approve", label: "✓ Approve & Ship Spoon" },
              { value: "deny", label: "✕ Deny" },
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
              y: inner.y + 6,
              columns: inner.columns,
              rows: 2,
            }),
        );
        text(frame, inner.x, inner.y + 9, "enter confirms · esc denies", muted, inner);
      });
    },
  );
}

function renderForgeTab(
  frame: Frame,
  rect: { x: number; y: number; columns: number; rows: number },
  state: StudioState,
  cb: StudioCallbacks,
  palette: {
    muted: number;
    second: number;
    panelStyle: number;
    raised: number;
    amberBold: number;
    greenStyle: number;
    blueStyle: number;
  },
): void {
  const wide = rect.columns >= 94;
  const [chatArea, sideArea] = wide
    ? split(rect, "columns", [-1, 34], 1)
    : [rect, undefined];
  if (!chatArea) return;

  const composerRows = 4;
  const [logRect, , composerRect] = split(chatArea, "rows", [-1, 1, composerRows]);
  if (!logRect || !composerRect) return;

  // Draw Composer FIRST so Textarea takes default focus!
  const composerBox = {
    x: composerRect.x + 1,
    y: composerRect.y,
    columns: Math.max(12, composerRect.columns - 2),
    rows: composerRect.rows,
  };
  fill(frame.cells, composerBox, palette.raised);
  text(
    frame,
    composerBox.x + 1,
    composerBox.y + 1,
    "›",
    frame.styles.style({ fg: AMBER, bg: RAISED, bold: true }),
  );

  Textarea.Root(
    frame,
    {
      id: "forge-prompt",
      label: "Forge Prompt",
      autoFocus: state.pendingApproval === null,
      value: state.draft,
      onValueChange: (value) => {
        state.draft = value;
      },
      onSubmit: (value) => {
        const trimmed = value.trim();
        if (!trimmed) return;
        state.draft = "";
        cb.onSend(trimmed);
      },
    },
    (root) => {
      Textarea.Field(root, {
        x: composerBox.x + 3,
        y: composerBox.y + 1,
        columns: Math.max(8, composerBox.columns - 5),
        rows: Math.max(1, composerBox.rows - 2),
      });
      if (state.draft.length === 0) {
        text(
          frame,
          composerBox.x + 4,
          composerBox.y + 1,
          "Describe an eve agent to forge… (or /new, /refresh, /spoons)",
          frame.styles.style({ fg: MUTED, bg: RAISED }),
          composerBox,
        );
      }
    },
  );

  // Transcript ScrollArea
  const transcriptRect = {
    x: logRect.x + 1,
    y: logRect.y,
    columns: Math.max(16, logRect.columns - 2),
    rows: logRect.rows,
  };
  const renderedLines = buildTranscriptLines(frame, state, transcriptRect.columns - 2);
  ScrollArea.Root(
    frame,
    {
      id: "forge-transcript",
      label: "Blacksmith Transcript",
      total: renderedLines.length,
      stickToEnd: true,
    },
    (area) => {
      ScrollArea.Viewport(area, transcriptRect, (view) => {
        const offset = view.api.offset();
        drawLines(
          frame,
          view.rect,
          renderedLines.slice(offset, offset + view.rect.rows),
        );
      });
    },
  );

  // Right sidebar: Anvil Status & Starters
  if (sideArea) {
    fill(frame.cells, sideArea, palette.panelStyle);
    drawBox(frame.cells, sideArea, {
      border: "rounded",
      style: frame.styles.style({ fg: BORDER, bg: PANEL }),
      title: " ANVIL ",
      titleStyle: frame.styles.style({ fg: AMBER, bg: PANEL, bold: true }),
    });

    const sx = sideArea.x + 2;
    const sw = Math.max(10, sideArea.columns - 4);
    const clip = { x: sx, y: sideArea.y + 1, columns: sw, rows: sideArea.rows - 2 };
    let y = sideArea.y + 2;

    const active = state.spoons.find((s) => s.slug === state.activeSlug) ?? state.spoons[0];
    text(frame, sx, y++, "ACTIVE SPOON", frame.styles.style({ fg: MUTED, bg: PANEL }), clip);
    if (active) {
      text(frame, sx, y++, active.name, frame.styles.style({ fg: FG, bg: PANEL, bold: true }), clip);
      const badgeColor = STATUS_COLORS[active.status] ?? MUTED;
      text(
        frame,
        sx,
        y++,
        `● ${active.status.toUpperCase()}  ${active.verification ? `${active.verification.passedCount}/${active.verification.totalCount}` : ""}`,
        frame.styles.style({ fg: badgeColor, bg: PANEL }),
        clip,
      );
      if (active.verification) {
        drawMeter(
          frame,
          { x: sx, y: y++, columns: Math.min(sw, 26), rows: 1 },
          active.verification.passedCount / Math.max(1, active.verification.totalCount),
          {
            style: frame.styles.style({ fg: GREEN, bg: PANEL }),
            track: frame.styles.style({ fg: BORDER, bg: PANEL }),
          },
        );
      }
      if (active.deployment?.url) {
        text(frame, sx, y++, active.deployment.url, frame.styles.style({ fg: BLUE, bg: PANEL }), clip);
      }
    } else {
      text(frame, sx, y++, "None forged yet", frame.styles.style({ fg: SECOND, bg: PANEL }), clip);
    }

    y += 1;
    text(frame, sx, y++, "QUICK FORGE (CTRL+1..3)", frame.styles.style({ fg: MUTED, bg: PANEL }), clip);
    for (const preset of QUICK_PROMPTS) {
      if (y >= sideArea.y + sideArea.rows - 6) break;
      text(
        frame,
        sx,
        y++,
        `[${preset.key}] ${preset.label}`,
        frame.styles.style({ fg: SECOND, bg: PANEL }),
        clip,
      );
    }

    y += 1;
    if (y < sideArea.y + sideArea.rows - 3) {
      text(frame, sx, y++, "RECENT ACTIVITY", frame.styles.style({ fg: MUTED, bg: PANEL }), clip);
      for (const span of state.spans.slice(0, 5)) {
        if (y >= sideArea.y + sideArea.rows - 1) break;
        const c = SPAN_COLORS[span.status];
        text(
          frame,
          sx,
          y++,
          `● ${span.name} (${formatDuration(span.durationMs)})`,
          frame.styles.style({ fg: c, bg: PANEL }),
          clip,
        );
      }
    }
  }
}

function renderSpoonsTab(
  frame: Frame,
  rect: { x: number; y: number; columns: number; rows: number },
  state: StudioState,
  cb: StudioCallbacks,
  palette: {
    muted: number;
    second: number;
    panelStyle: number;
    amberBold: number;
    greenStyle: number;
    blueStyle: number;
    redStyle: number;
  },
): void {
  if (state.spoons.length === 0) {
    text(frame, rect.x + 2, rect.y + 2, "No Spoons forged yet.", palette.amberBold);
    text(
      frame,
      rect.x + 2,
      rect.y + 4,
      "Switch to tab 1 (F1) and ask the Blacksmith to forge an eve agent — or press Ctrl+1.",
      palette.second,
      rect,
    );
    return;
  }

  const [leftCol, rightCol] = split(rect, "columns", [28, -1], 1);
  if (!leftCol || !rightCol) return;

  // Left column: Spoon roster
  text(frame, leftCol.x + 1, leftCol.y, "FORGED SPOONS", palette.muted);
  const selected =
    state.spoons.find((s) => s.slug === state.selectedSlug) ?? state.spoons[0]!;
  if (state.selectedSlug !== selected.slug) {
    state.selectedSlug = selected.slug;
    state.selectedFile = selected.files[0]?.path ?? "";
  }

  Listbox.Root(
    frame,
    {
      id: "spoon-roster",
      label: "Forged Spoons",
      value: selected.slug,
      activation: "automatic",
      items: state.spoons.map((s) => {
        const mark = s.slug === state.activeSlug ? "★ " : "  ";
        const score = s.verification
          ? ` ${s.verification.passedCount}/${s.verification.totalCount}`
          : "";
        return {
          value: s.slug,
          label: `${mark}${s.slug}${score}`,
        };
      }),
      onValueChange: (val) => {
        state.selectedSlug = val;
        const found = state.spoons.find((s) => s.slug === val);
        state.selectedFile = found?.files[0]?.path ?? "";
      },
    },
    (root) => {
      Listbox.Content(root, {
        x: leftCol.x + 1,
        y: leftCol.y + 1,
        columns: Math.max(10, leftCol.columns - 1),
        rows: Math.max(1, leftCol.rows - 1),
      });
    },
  );

  // Right column: metadata header + file picker + file preview
  const [metaRect, filesAndCode] = split(rightCol, "rows", [6, -1], 1);
  if (!metaRect || !filesAndCode) return;

  fill(frame.cells, metaRect, palette.panelStyle);
  const mx = metaRect.x + 2;
  const mclip = { x: mx, y: metaRect.y, columns: Math.max(10, metaRect.columns - 4), rows: metaRect.rows };
  const badgeColor = STATUS_COLORS[selected.status] ?? MUTED;
  let cur = text(
    frame,
    mx,
    metaRect.y + 1,
    `${selected.name} `,
    frame.styles.style({ fg: "#ffffff", bg: PANEL, bold: true }),
    mclip,
  );
  text(
    frame,
    cur,
    metaRect.y + 1,
    `[${selected.status.toUpperCase()}]${selected.slug === state.activeSlug ? " ★ ACTIVE" : ""}`,
    frame.styles.style({ fg: badgeColor, bg: PANEL, bold: true }),
    mclip,
  );
  text(frame, mx, metaRect.y + 2, selected.tagline, frame.styles.style({ fg: SECOND, bg: PANEL }), mclip);
  text(
    frame,
    mx,
    metaRect.y + 3,
    `Model: ${selected.blueprint.model} · Tools: ${selected.blueprint.tools.map((t) => t.name).join(", ") || "none"} · Photon: ${selected.blueprint.includePhoton ? "yes" : "no"}`,
    frame.styles.style({ fg: MUTED, bg: PANEL }),
    mclip,
  );
  const shipInfo = selected.deployment?.url
    ? `Live: ${selected.deployment.url}`
    : selected.status === "live"
      ? `LIVE dynamically in this deployment — press Ctrl+T to run now`
      : selected.deployment?.localDir
        ? `Local: ${selected.deployment.localDir}`
        : "Not activated yet — approve ship_spoon to go live immediately";
  text(
    frame,
    mx,
    metaRect.y + 4,
    shipInfo,
    frame.styles.style({ fg: selected.deployment?.url ? BLUE : AMBER, bg: PANEL }),
    mclip,
  );

  const [fileListRect, codeRect] = split(filesAndCode, "columns", [28, -1], 1);
  if (!fileListRect || !codeRect) return;

  const activeFile =
    selected.files.find((f) => f.path === state.selectedFile) ?? selected.files[0];

  text(frame, fileListRect.x, fileListRect.y, "FILES", palette.muted);
  Listbox.Root(
    frame,
    {
      id: "spoon-files",
      label: "Spoon Files",
      value: activeFile?.path ?? "",
      activation: "automatic",
      items: selected.files.map((f) => ({ value: f.path, label: f.path })),
      onValueChange: (val) => {
        state.selectedFile = val;
      },
    },
    (root) => {
      Listbox.Content(root, {
        x: fileListRect.x,
        y: fileListRect.y + 1,
        columns: fileListRect.columns,
        rows: Math.max(1, fileListRect.rows - 1),
      });
    },
  );

  text(
    frame,
    codeRect.x,
    codeRect.y,
    activeFile ? `FILE · ${activeFile.path}` : "FILE",
    palette.amberBold,
    codeRect,
  );
  const codeLines = (activeFile?.content ?? "").split("\n");
  ScrollArea.Root(
    frame,
    {
      id: "spoon-code",
      label: "Code Viewer",
      lines: codeLines,
    },
    (area) => {
      ScrollArea.Viewport(area, {
        x: codeRect.x,
        y: codeRect.y + 1,
        columns: codeRect.columns,
        rows: Math.max(1, codeRect.rows - 1),
      });
    },
  );
  void cb;
}

function renderTraceTab(
  frame: Frame,
  rect: { x: number; y: number; columns: number; rows: number },
  state: StudioState,
  palette: {
    muted: number;
    second: number;
    panelStyle: number;
    amberBold: number;
    greenStyle: number;
    blueStyle: number;
  },
): void {
  const [infraRect, traceRect] = split(rect, "rows", [7, -1], 1);
  if (!infraRect || !traceRect) return;

  fill(frame.cells, infraRect, palette.panelStyle);
  drawBox(frame.cells, infraRect, {
    border: "rounded",
    style: frame.styles.style({ fg: BORDER, bg: PANEL }),
    title: " VERCEL EVE SERVICES & MCP ",
    titleStyle: frame.styles.style({ fg: BLUE, bg: PANEL, bold: true }),
  });

  const ix = infraRect.x + 2;
  const iclip = { x: ix, y: infraRect.y + 1, columns: Math.max(10, infraRect.columns - 4), rows: infraRect.rows - 2 };
  text(
    frame,
    ix,
    infraRect.y + 1,
    `Endpoint: ${state.baseUrl}   Session: ${state.sessionId ?? "(starts on first message)"}`,
    frame.styles.style({ fg: FG, bg: PANEL }),
    iclip,
  );
  text(
    frame,
    ix,
    infraRect.y + 2,
    `Runtime: ${state.status?.runtime ?? state.connection} (${state.status?.region ?? "local"})   Storage: ${state.status?.storage ?? "local"}   Auth: [vercelOidc(), localDev()]`,
    frame.styles.style({ fg: SECOND, bg: PANEL }),
    iclip,
  );
  text(
    frame,
    ix,
    infraRect.y + 3,
    `Photon iMessage: ${state.status?.photon.mode ?? "unconfigured"} (${state.status?.photon.route ?? "/eve/v1/photon"}) · Tapback 👍/👎 HITL enabled`,
    frame.styles.style({ fg: state.status?.photon.configured ? GREEN : AMBER, bg: PANEL }),
    iclip,
  );
  text(
    frame,
    ix,
    infraRect.y + 4,
    `TUI Agent MCP: run \`forging-spoons mcp\` (tui/agent) — agents can snapshot & drive tabs, HITL Dialog locked to humans`,
    frame.styles.style({ fg: MUTED, bg: PANEL }),
    iclip,
  );

  text(frame, traceRect.x + 1, traceRect.y, "LIVE EVE SESSION SPANS", palette.muted);
  if (state.spans.length === 0) {
    text(
      frame,
      traceRect.x + 1,
      traceRect.y + 2,
      "No events recorded yet. Send a message on tab 1 to stream live eve spans.",
      palette.second,
      traceRect,
    );
    return;
  }

  Table.Root(
    frame,
    {
      id: "trace-spans",
      label: "Session Spans",
      columns: [
        { label: "Kind", width: 10 },
        { label: "Name", width: 20 },
        { label: "Status", width: 11 },
        { label: "Time", width: 8, align: "right" },
        { label: "Detail" },
      ],
      rows: state.spans.map((s) => ({
        value: s.id,
        cells: [s.kind, s.name, s.status, formatDuration(s.durationMs), s.detail],
      })),
    },
    (root) => {
      Table.Content(root, {
        x: traceRect.x + 1,
        y: traceRect.y + 1,
        columns: Math.max(20, traceRect.columns - 2),
        rows: Math.max(1, traceRect.rows - 1),
      });
    },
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
    state.tab = "forge";
    return true;
  }
  if (matchesShortcut(key, "f2")) {
    state.tab = "spoons";
    return true;
  }
  if (matchesShortcut(key, "f3")) {
    state.tab = "trace";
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
  if (matchesShortcut(key, "ctrl+1")) {
    state.tab = "forge";
    cb.onSend(QUICK_PROMPTS[0]!.prompt);
    return true;
  }
  if (matchesShortcut(key, "ctrl+2")) {
    state.tab = "forge";
    cb.onSend(QUICK_PROMPTS[1]!.prompt);
    return true;
  }
  if (matchesShortcut(key, "ctrl+3")) {
    state.tab = "forge";
    cb.onSend(QUICK_PROMPTS[2]!.prompt);
    return true;
  }

  if (state.tab === "spoons" && !state.pendingApproval) {
    const selected = state.spoons.find((s) => s.slug === state.selectedSlug);
    if (selected && (matchesShortcut(key, "enter") || matchesShortcut(key, "ctrl+a"))) {
      cb.onActivateSpoon(selected.slug);
      return true;
    }
    if (selected && matchesShortcut(key, "ctrl+t")) {
      state.tab = "forge";
      cb.onActivateSpoon(selected.slug);
      cb.onSend(`Test-drive my active Spoon "${selected.slug}" using spoon_runner with a quick sample task.`);
      return true;
    }
  }

  return false;
}
