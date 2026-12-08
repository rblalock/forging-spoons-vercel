import { defineInstrumentation } from "eve/instrumentation";
import {
  type PersistedRun,
  type PersistedSpan,
  upsertPersistedRun,
} from "../lib/runs";

const activeRuns = new Map<string, PersistedRun>();
const sessionChannels = new Map<string, string>();
const sessionLatestPrompt = new Map<string, string>();
const dirtyRunIds = new Set<string>();

function clockNow(ms = Date.now()): string {
  return new Date(ms).toTimeString().slice(0, 8);
}

function summarize(value: unknown, max = 260): string {
  if (value === undefined || value === null) return "";
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  const compact = raw.replace(/\s+/g, " ").trim();
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact;
}

function fullFormat(value: unknown, max = 4000): string | undefined {
  if (value === undefined || value === null) return undefined;
  const raw = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function extractMessageText(message: unknown): string {
  if (typeof message === "string") return message;
  if (Array.isArray(message)) {
    return message
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .filter(Boolean)
      .join(" ");
  }
  if (message && typeof message === "object" && "text" in message && typeof message.text === "string") {
    return message.text;
  }
  return "";
}

function inferAgentFromText(text: string): string | null {
  const targetMatch = text.match(/\[Target forged agent:\s*([a-z0-9-]+)\]/i);
  if (targetMatch?.[1]) return targetMatch[1].toLowerCase();
  const tuiMatch = text.match(/^Target forged Spoon:\s*"([a-z0-9-]+)"/i);
  if (tuiMatch?.[1]) return tuiMatch[1].toLowerCase();
  const schedMatch = text.match(/Scheduled run for forged Spoon "([a-z0-9-]+)"/i);
  if (schedMatch?.[1]) return schedMatch[1].toLowerCase();
  const explicitMatch = text.trim().match(/^[@/]([a-z0-9][a-z0-9-]{1,40})\b/i);
  if (explicitMatch?.[1] && explicitMatch[1].toLowerCase() !== "builder") {
    return explicitMatch[1].toLowerCase();
  }
  return null;
}

function cleanPrompt(text: string): string {
  const withoutTag = text
    .replace(/^\[Target forged agent:\s*[a-z0-9-]+\][\s\S]*?User message:\s*/i, "")
    .replace(/^Target forged Spoon:\s*"[a-z0-9-]+[\s\S]*?:\n\n/i, "")
    .trim();
  return (withoutTag || text || "(turn)").replace(/\s+/g, " ").slice(0, 200);
}

function runKey(sessionId: string, turnId: string): string {
  return `${sessionId}:${turnId}`;
}

function channelLabel(raw?: string): string {
  if (!raw) return "eve";
  const lower = raw.toLowerCase();
  if (lower.includes("photon") || lower.includes("imessage")) return "iMessage";
  if (lower.includes("schedule")) return "schedule";
  if (lower.includes("eve")) return "eve";
  return raw.replace(/^channel:/, "");
}

function inferChannel(opts: {
  cached?: string;
  channelName?: string;
  channelKind?: string;
  principalId?: string;
  prompt?: string;
  context?: readonly string[];
}): string {
  if (opts.channelKind && /photon|imessage/i.test(opts.channelKind)) return "iMessage";
  if (opts.channelName && /photon|imessage/i.test(opts.channelName)) return "iMessage";
  if (opts.principalId?.toLowerCase().startsWith("photon:")) return "iMessage";
  if (opts.context?.some((c) => /Inbound Photon iMessage/i.test(c))) return "iMessage";
  if (opts.prompt?.startsWith("Tapback:")) return "iMessage";
  if (opts.prompt?.startsWith("Scheduled run for forged Spoon")) return "schedule";
  if (opts.cached && opts.cached !== "eve") return opts.cached;
  return channelLabel(opts.channelKind ?? opts.channelName ?? opts.cached);
}

async function flushDirty(): Promise<void> {
  const ids = [...dirtyRunIds];
  dirtyRunIds.clear();
  for (const id of ids) {
    const run = activeRuns.get(id);
    if (run) {
      await upsertPersistedRun(run).catch((err) => {
        console.error("[forging-spoons] Failed persisting run:", err);
      });
    }
  }
}

export default defineInstrumentation({
  tracePolicy: () => ({
    emit: true,
    recordInputs: true,
    recordOutputs: true,
  }),
  events: {
    "session.started": (event) => {
      const label = event.scheduleId
        ? "schedule"
        : channelLabel(event.channelKind ?? event.channelType);
      sessionChannels.set(event.sessionId, label);
    },

    "delivery.consumed": (event) => {
      const rawText = extractMessageText(event.input?.message);
      const detectedChannel = inferChannel({
        cached: sessionChannels.get(event.sessionId),
        channelKind: event.delivery?.channelKind,
        channelName: event.delivery?.channelName,
        prompt: rawText,
        context: event.input?.context,
      });
      sessionChannels.set(event.sessionId, detectedChannel);
      if (rawText) {
        sessionLatestPrompt.set(event.sessionId, rawText);
      }
      if (event.turnId) {
        const run = activeRuns.get(runKey(event.sessionId, event.turnId));
        if (run) {
          run.channel = detectedChannel;
          if (rawText) {
            run.prompt = cleanPrompt(rawText);
            const inferred = inferAgentFromText(rawText);
            if (inferred) run.agent = inferred;
          }
          dirtyRunIds.add(run.id);
        }
      }
    },

    "turn.started": async (event) => {
      // Only create top-level run records for root turns; subagent calls appear as spans.
      if (event.parentLineage) return;
      const now = Date.now();
      const rawPrompt = sessionLatestPrompt.get(event.sessionId) ?? "";
      const agent = inferAgentFromText(rawPrompt) ?? "builder";
      const channel = inferChannel({
        cached: sessionChannels.get(event.sessionId),
        principalId: event.initiatorPrincipal?.id ?? event.currentPrincipal?.id,
        prompt: rawPrompt,
      });
      sessionChannels.set(event.sessionId, channel);
      const id = runKey(event.sessionId, event.turnId);
      const run: PersistedRun = {
        id,
        sessionId: event.sessionId,
        agent,
        channel,
        prompt: cleanPrompt(rawPrompt),
        startedAtMs: now,
        startedAtClock: clockNow(now),
        status: "running",
        tokensIn: 0,
        tokensOut: 0,
        spans: [
          {
            id: `turn_${event.turnId}`,
            name: `${agent}.turn`,
            kind: "turn",
            startMs: 0,
            status: "running",
            detail: `${channel} · ${cleanPrompt(rawPrompt)}`,
          },
        ],
        logs: [
          {
            at: clockNow(now),
            level: "info",
            event: "turn.started",
            text: `channel=${channel} agent=${agent}`,
          },
        ],
      };
      activeRuns.set(id, run);
      await upsertPersistedRun(run).catch(() => {});
    },

    "call.requested": (event) => {
      const turnId = event.scope.turnId;
      if (!turnId) return;
      const id = runKey(event.scope.rootSessionId, turnId);
      const run = activeRuns.get(id);
      if (!run) return;

      const now = Date.now();
      const name = event.toolName || event.capability.name || "tool";
      const kind: PersistedSpan["kind"] =
        event.capability.kind === "agent" || name === "spoon_runner" || name === "call_spoon"
          ? "subagent"
          : "tool";

      // If builder activates or delegates to a specific Spoon, tag the run if appropriate.
      if (
        (name === "activate_spoon" || name === "call_spoon") &&
        event.input &&
        typeof event.input === "object" &&
        "slug" in event.input &&
        typeof (event.input as { slug?: unknown }).slug === "string"
      ) {
        const slug = (event.input as { slug: string }).slug;
        if (run.agent === "builder" && run.channel === "iMessage") {
          run.agent = slug;
          if (run.spans[0]?.kind === "turn") {
            run.spans[0].name = `${slug}.turn`;
          }
        }
      }

      run.spans.push({
        id: event.idempotencyKey || event.callId,
        name,
        kind,
        startMs: Math.max(0, (event.startedAtMs ?? now) - run.startedAtMs),
        status: "running",
        detail: summarize(event.input),
        fullInput: fullFormat(event.input),
      });
      run.logs.unshift({
        at: clockNow(now),
        level: "info",
        event: name,
        text: summarize(event.input, 140) || "called",
      });
      dirtyRunIds.add(run.id);
    },

    "call.settled": (event) => {
      const turnId = event.scope.turnId;
      if (!turnId) return;
      const id = runKey(event.scope.rootSessionId, turnId);
      const run = activeRuns.get(id);
      if (!run) return;

      const now = Date.now();
      const span =
        run.spans.find((s) => s.id === event.idempotencyKey) ??
        [...run.spans].reverse().find((s) => s.status === "running" && s.kind !== "turn");
      if (span) {
        span.endMs = Math.max(span.startMs + 1, (event.completedAtMs ?? now) - run.startedAtMs);
        span.status =
          event.outcome === "completed"
            ? "completed"
            : event.outcome === "rejected"
              ? "rejected"
              : "failed";
        const outSummary = summarize(event.output ?? event.error ?? event.reason ?? event.outcome);
        if (outSummary) span.detail = outSummary;
        const outFull = fullFormat(event.output ?? event.error ?? event.reason);
        if (outFull) span.fullOutput = outFull;
      }

      if (event.usage) {
        run.tokensIn += event.usage.inputTokens ?? 0;
        run.tokensOut += event.usage.outputTokens ?? 0;
      }

      run.logs.unshift({
        at: clockNow(now),
        level: event.outcome === "completed" ? "info" : "warn",
        event: span?.name ?? "call.settled",
        text: summarize(event.output ?? event.error ?? event.outcome, 160),
      });
      dirtyRunIds.add(run.id);
    },

    "model.call.settled": (event) => {
      const turnId = event.scope.turnId;
      if (!turnId || event.outcome !== "completed") return;
      const id = runKey(event.scope.rootSessionId, turnId);
      const run = activeRuns.get(id);
      if (!run) return;
      run.tokensIn += event.usage.inputTokens ?? 0;
      run.tokensOut += event.usage.outputTokens ?? 0;
      dirtyRunIds.add(run.id);
    },

    "interaction.opened": async (event) => {
      const turnId = event.scope.turnId;
      if (!turnId) return;
      const id = runKey(event.scope.rootSessionId, turnId);
      const run = activeRuns.get(id);
      if (!run) return;

      const now = Date.now();
      run.status = "paused";
      const label = event.call?.name ?? event.signIn?.name ?? event.kind;
      run.spans.push({
        id: event.interactionId,
        name: event.kind === "sign-in" ? `sign-in:${label}` : `approval:${label}`,
        kind: event.kind === "sign-in" ? "signin" : "approval",
        startMs: Math.max(0, now - run.startedAtMs),
        status: "paused",
        detail: event.request?.prompt ?? `Waiting for ${event.kind}`,
      });
      run.logs.unshift({
        at: clockNow(now),
        level: "warn",
        event: `interaction.${event.kind}`,
        text: event.request?.prompt ?? `Waiting on ${label}`,
      });
      await upsertPersistedRun(run).catch(() => {});
    },

    "interaction.settled": (event) => {
      const turnId = event.scope.turnId;
      if (!turnId) return;
      const id = runKey(event.scope.rootSessionId, turnId);
      const run = activeRuns.get(id);
      if (!run) return;

      const now = Date.now();
      if (run.status === "paused") run.status = "running";
      const span = run.spans.find((s) => s.id === event.interactionId);
      if (span) {
        span.endMs = Math.max(span.startMs + 1, now - run.startedAtMs);
        span.status = event.outcome === "accepted" ? "completed" : "rejected";
        span.detail = `${event.outcome}${event.reason ? `: ${event.reason}` : ""}`;
      }
      run.logs.unshift({
        at: clockNow(now),
        level: "info",
        event: "interaction.settled",
        text: `${event.kind} ${event.outcome}`,
      });
      dirtyRunIds.add(run.id);
    },

    "turn.settled": async (event) => {
      const id = runKey(event.sessionId, event.turnId);
      const run = activeRuns.get(id);
      if (!run) return;

      const now = Date.now();
      run.endedAtMs = now;
      run.status = event.outcome === "failed" ? "failed" : "completed";
      const rootSpan = run.spans[0];
      if (rootSpan && rootSpan.kind === "turn") {
        rootSpan.endMs = Math.max(1, now - run.startedAtMs);
        rootSpan.status = run.status;
        rootSpan.detail = event.outcome;
      }
      run.logs.unshift({
        at: clockNow(now),
        level: event.outcome === "failed" ? "error" : "info",
        event: "turn.settled",
        text: event.outcome,
      });
      dirtyRunIds.delete(id);
      await upsertPersistedRun(run).catch((err) => {
        console.error("[forging-spoons] Failed flushing settled run:", err);
      });
      activeRuns.delete(id);
    },
  },
  flush: flushDirty,
});
