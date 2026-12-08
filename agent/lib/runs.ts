import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MemoryDocumentBackend } from "eve/memory/file";
import { isVercelBlobConfigured, resolveForgeRoot } from "./spoons";

export type PersistedSpanKind = "turn" | "tool" | "subagent" | "approval" | "signin";
export type PersistedSpanStatus = "running" | "completed" | "failed" | "rejected" | "paused";

export interface PersistedSpan {
  id: string;
  name: string;
  kind: PersistedSpanKind;
  startMs: number;
  endMs?: number;
  status: PersistedSpanStatus;
  detail?: string;
  fullInput?: string;
  fullOutput?: string;
}

export interface PersistedLogEntry {
  at: string;
  level: "info" | "warn" | "error";
  event: string;
  text: string;
}

export interface PersistedRun {
  id: string;
  sessionId: string;
  agent: string;
  channel: string;
  prompt: string;
  startedAtMs: number;
  startedAtClock: string;
  endedAtMs?: number;
  status: "running" | "completed" | "failed" | "paused";
  tokensIn: number;
  tokensOut: number;
  spans: PersistedSpan[];
  logs: PersistedLogEntry[];
}

interface RunsStoreData {
  version: 1;
  runs: PersistedRun[];
}

const RUNS_BLOB_KEY = "runs-v1";
const MAX_STORED_RUNS = 50;
const MAX_SPANS_PER_RUN = 40;
const MAX_LOGS_PER_RUN = 60;

let memoryRuns: RunsStoreData | null = null;
let runsBlobPromise: Promise<MemoryDocumentBackend | null> | null = null;
let lastRunsBlobVersion: string | null = null;

async function getRunsBlobBackend(): Promise<MemoryDocumentBackend | null> {
  if (!isVercelBlobConfigured()) return null;
  if (!runsBlobPromise) {
    const storeId =
      process.env.EVE_MEMORY_BLOB_STORE_ID?.trim() ||
      process.env.BLOB_STORE_ID?.trim() ||
      undefined;
    const token =
      process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN?.trim() ||
      process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      undefined;
    runsBlobPromise = import("eve/memory/file/vercel")
      .then(({ vercelBlob }) =>
        vercelBlob({
          prefix: "forging-spoons",
          ...(storeId ? { storeId } : token ? { token } : {}),
        }),
      )
      .catch((err) => {
        console.error("[forging-spoons] Failed to init runs Blob backend:", err);
        return null;
      });
  }
  return runsBlobPromise;
}

function resolveRunsPath(): string {
  return path.join(resolveForgeRoot(), ".forging-spoons", "runs.json");
}

function normalizeRun(run: PersistedRun): PersistedRun {
  return {
    ...run,
    prompt: run.prompt.slice(0, 280),
    spans: run.spans.slice(0, MAX_SPANS_PER_RUN).map((s) => ({
      ...s,
      detail: s.detail ? s.detail.slice(0, 400) : undefined,
      fullInput: s.fullInput ? s.fullInput.slice(0, 4000) : undefined,
      fullOutput: s.fullOutput ? s.fullOutput.slice(0, 4000) : undefined,
    })),
    logs: run.logs.slice(0, MAX_LOGS_PER_RUN).map((l) => ({
      ...l,
      text: l.text.slice(0, 600),
    })),
  };
}

export async function loadRunsStore(): Promise<RunsStoreData> {
  const blob = await getRunsBlobBackend();
  if (blob) {
    try {
      const doc = await blob.read({
        key: RUNS_BLOB_KEY,
        signal: AbortSignal.timeout(6_000),
      });
      if (doc) {
        lastRunsBlobVersion = doc.version;
        const parsed = JSON.parse(doc.content) as RunsStoreData;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.runs)) {
          memoryRuns = parsed;
          return { version: 1, runs: [...parsed.runs] };
        }
      }
    } catch (err) {
      console.error("[forging-spoons] Runs Blob read failed:", err);
    }
  }

  try {
    const raw = await readFile(resolveRunsPath(), "utf8");
    const parsed = JSON.parse(raw) as RunsStoreData;
    if (parsed && parsed.version === 1 && Array.isArray(parsed.runs)) {
      memoryRuns = parsed;
      return { version: 1, runs: [...parsed.runs] };
    }
  } catch {
    // No local runs yet.
  }

  if (memoryRuns) {
    return { version: 1, runs: [...memoryRuns.runs] };
  }
  return { version: 1, runs: [] };
}

export async function saveRunsStore(data: RunsStoreData): Promise<void> {
  const trimmed: RunsStoreData = {
    version: 1,
    runs: data.runs
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .slice(0, MAX_STORED_RUNS)
      .map(normalizeRun),
  };
  memoryRuns = trimmed;
  const serialized = JSON.stringify(trimmed);

  const blob = await getRunsBlobBackend();
  if (blob) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const doc = await blob.write({
          key: RUNS_BLOB_KEY,
          content: serialized,
          expectedVersion: lastRunsBlobVersion,
          signal: AbortSignal.timeout(6_000),
        });
        lastRunsBlobVersion = doc.version;
        break;
      } catch (err) {
        if (attempt === 1) {
          console.error("[forging-spoons] Runs Blob write failed:", err);
        }
        try {
          const latest = await blob.read({
            key: RUNS_BLOB_KEY,
            signal: AbortSignal.timeout(4_000),
          });
          lastRunsBlobVersion = latest?.version ?? null;
        } catch {
          break;
        }
      }
    }
  }

  try {
    const filePath = resolveRunsPath();
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, serialized, "utf8");
  } catch {
    // Ignore on read-only filesystem.
  }
}

export async function upsertPersistedRun(run: PersistedRun): Promise<void> {
  const store = await loadRunsStore();
  const idx = store.runs.findIndex((r) => r.id === run.id);
  if (idx >= 0) {
    store.runs[idx] = normalizeRun(run);
  } else {
    store.runs.unshift(normalizeRun(run));
  }
  await saveRunsStore(store);
}

export async function listPersistedRuns(opts?: {
  agent?: string;
  limit?: number;
}): Promise<PersistedRun[]> {
  const store = await loadRunsStore();
  let runs = store.runs;
  if (opts?.agent) {
    runs = runs.filter((r) => r.agent === opts.agent);
  }
  const limit = Math.min(MAX_STORED_RUNS, Math.max(1, opts?.limit ?? 40));
  return runs.slice(0, limit);
}
