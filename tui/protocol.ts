export interface SpoonFile {
  path: string;
  content: string;
}

export interface SpoonVerificationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface SpoonVerificationReport {
  verifiedAt: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  durationMs: number;
  checks: SpoonVerificationCheck[];
}

export interface SpoonDeploymentInfo {
  target: "live" | "local" | "vercel";
  shippedAt: string;
  localDir?: string;
  url?: string;
  note?: string;
}

export interface SpoonRecord {
  slug: string;
  name: string;
  tagline: string;
  status: "draft" | "verified" | "live" | "shipped" | "deployed";
  createdAt: string;
  updatedAt: string;
  blueprint: {
    slug: string;
    name: string;
    tagline: string;
    model: string;
    reasoning: string;
    instructions: string;
    includePhoton: boolean;
    tools: Array<{ name: string; description: string; requiresApproval?: boolean }>;
    connections?: Array<{
      name: string;
      kind: string;
      description: string;
      authMode?: string;
    }>;
    skills: Array<{ name: string; description: string }>;
    schedules: Array<{ name: string; cron: string; timezone?: string; prompt: string }>;
  };
  files: SpoonFile[];
  verification?: SpoonVerificationReport;
  deployment?: SpoonDeploymentInfo;
}

export interface ForgeStatus {
  ok: boolean;
  app: string;
  runtime: string;
  region: string;
  storage?: string;
  photon: {
    mode: string;
    configured: boolean;
    route: string;
  };
  agent: {
    name: string;
    tools: string[];
    skills: string[];
  };
  spoons: {
    count: number;
    activeSlug: string | null;
    verifiedCount: number;
    deployedCount: number;
  };
}

export interface StreamEvent {
  type: string;
  at: string;
  line: number;
  scope?: Record<string, unknown>;
  data: Record<string, unknown>;
}

export interface RemoteRunSpan {
  id: string;
  name: string;
  kind: "turn" | "tool" | "subagent" | "approval" | "signin";
  startMs: number;
  endMs?: number;
  status: "running" | "completed" | "failed" | "rejected" | "paused";
  detail?: string;
  fullInput?: string;
  fullOutput?: string;
}

export interface RemoteRunLog {
  at: string;
  level: "info" | "warn" | "error";
  event: string;
  text: string;
}

export interface RemoteRunRecord {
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
  spans: RemoteRunSpan[];
  logs: RemoteRunLog[];
}

export interface ForgeClientConfig {
  baseUrl: string;
  token?: string;
  bypassToken?: string;
}

export class ForgeHttpClient {
  readonly baseUrl: string;
  readonly token?: string;
  readonly bypassToken?: string;

  constructor(config: ForgeClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.token = config.token;
    this.bypassToken = config.bypassToken;
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.token) {
      headers.authorization = `Bearer ${this.token}`;
      headers["x-vercel-trusted-oidc-idp-token"] = this.token;
    }
    if (this.bypassToken) {
      headers["x-vercel-protection-bypass"] = this.bypassToken;
    }
    return headers;
  }

  async health(): Promise<{ ok: boolean; status: string }> {
    const res = await fetch(`${this.baseUrl}/eve/v1/health`, {
      headers: this.buildHeaders(),
    });
    if (!res.ok) throw new Error(`Health HTTP ${res.status}`);
    return (await res.json()) as { ok: boolean; status: string };
  }

  async forgeStatus(): Promise<ForgeStatus> {
    const res = await fetch(`${this.baseUrl}/eve/v1/forge/status`, {
      headers: this.buildHeaders(),
    });
    if (!res.ok) throw new Error(`Status HTTP ${res.status}`);
    return (await res.json()) as ForgeStatus;
  }

  async listSpoons(): Promise<{ activeSlug: string | null; spoons: SpoonRecord[] }> {
    const res = await fetch(`${this.baseUrl}/eve/v1/forge/spoons`, {
      headers: this.buildHeaders(),
    });
    if (!res.ok) throw new Error(`Spoons HTTP ${res.status}`);
    return (await res.json()) as { activeSlug: string | null; spoons: SpoonRecord[] };
  }

  async activateSpoon(slug: string): Promise<{ ok: boolean; activeSlug: string }> {
    const res = await fetch(
      `${this.baseUrl}/eve/v1/forge/spoons/${encodeURIComponent(slug)}/activate`,
      {
        method: "POST",
        headers: this.buildHeaders(),
      },
    );
    if (!res.ok) throw new Error(`Activate HTTP ${res.status}`);
    return (await res.json()) as { ok: boolean; activeSlug: string };
  }

  async deleteSpoon(slug: string): Promise<{ ok: boolean; deletedSlug: string }> {
    const res = await fetch(
      `${this.baseUrl}/eve/v1/forge/spoons/${encodeURIComponent(slug)}`,
      {
        method: "DELETE",
        headers: this.buildHeaders(),
      },
    );
    if (!res.ok) throw new Error(`Delete HTTP ${res.status}`);
    return (await res.json()) as { ok: boolean; deletedSlug: string };
  }

  async listRuns(limit = 40): Promise<{ runs: RemoteRunRecord[] }> {
    const res = await fetch(`${this.baseUrl}/eve/v1/forge/runs?limit=${limit}`, {
      headers: this.buildHeaders(),
    });
    if (!res.ok) throw new Error(`Runs HTTP ${res.status}`);
    return (await res.json()) as { runs: RemoteRunRecord[] };
  }

  async createSession(message?: string): Promise<{ sessionId: string; deliveryId?: string }> {
    const hasMessage = typeof message === "string" && message.length > 0;
    const res = await fetch(`${this.baseUrl}/eve/v1/session`, {
      method: "POST",
      headers: this.buildHeaders(hasMessage ? { "content-type": "application/json" } : undefined),
      body: hasMessage ? JSON.stringify({ message }) : undefined,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Session create HTTP ${res.status}: ${text.slice(0, 160)}`);
    }
    return (await res.json()) as { sessionId: string; deliveryId?: string };
  }

  async sendMessage(sessionId: string, message: string): Promise<{ deliveryId?: string }> {
    const res = await fetch(`${this.baseUrl}/eve/v1/session/${encodeURIComponent(sessionId)}`, {
      method: "POST",
      headers: this.buildHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({ message }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Send HTTP ${res.status}: ${text.slice(0, 160)}`);
    }
    return (await res.json()) as { deliveryId?: string };
  }

  async respondInteraction(
    sessionId: string,
    interactionId: string,
    optionId: "approve" | "deny",
  ): Promise<void> {
    const res = await fetch(`${this.baseUrl}/eve/v1/session/${encodeURIComponent(sessionId)}`, {
      method: "POST",
      headers: this.buildHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({
        answers: [{ interactionId, optionId }],
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Respond HTTP ${res.status}: ${text.slice(0, 160)}`);
    }
  }

  async cancelTurn(sessionId: string): Promise<void> {
    await fetch(`${this.baseUrl}/eve/v1/session/${encodeURIComponent(sessionId)}/cancel`, {
      method: "POST",
      headers: this.buildHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({}),
    });
  }

  async streamSession(
    sessionId: string,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    let cursor = 0;
    while (!signal?.aborted) {
      const url = `${this.baseUrl}/eve/v1/session/${encodeURIComponent(sessionId)}/stream?startIndex=${cursor}`;
      const res = await fetch(url, {
        headers: this.buildHeaders({ accept: "application/x-ndjson" }),
        signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Stream HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let ended = false;
      let leaseEnded = false;

      while (!signal?.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl = buffer.indexOf("\n");
        while (nl >= 0) {
          const raw = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (raw.length > 0) {
            const parsed = parseNdjsonLine(raw, cursor);
            if (parsed.control === "stream.ended") {
              ended = true;
            } else if (parsed.control === "stream.lease-ended") {
              leaseEnded = true;
            } else {
              if (parsed.advanceCursor) cursor++;
              for (const ev of parsed.events) {
                onEvent(ev);
              }
            }
          }
          nl = buffer.indexOf("\n");
        }
      }

      if (ended || signal?.aborted) break;
      if (!leaseEnded) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  }
}

export function parseNdjsonLine(
  raw: string,
  lineNumber: number,
): {
  control?: string;
  advanceCursor: boolean;
  events: StreamEvent[];
} {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { advanceCursor: false, events: [] };
  }

  if (typeof obj.$eve === "string") {
    return { control: obj.$eve, advanceCursor: false, events: [] };
  }

  if (obj.progress && typeof obj.progress === "object") {
    const p = obj.progress as Record<string, unknown>;
    if (typeof p.type === "string") {
      return {
        advanceCursor: true,
        events: [
          {
            type: p.type,
            at: new Date().toISOString(),
            line: lineNumber,
            scope: (p.scope as Record<string, unknown>) ?? undefined,
            data: (p.data as Record<string, unknown>) ?? {},
          },
        ],
      };
    }
  }

  if (Array.isArray(obj.facts)) {
    const at = typeof obj.at === "string" ? obj.at : new Date().toISOString();
    const events: StreamEvent[] = [];
    for (const item of obj.facts) {
      if (item && typeof item === "object") {
        const fact = item as Record<string, unknown>;
        if (typeof fact.type === "string") {
          events.push({
            type: fact.type,
            at,
            line: lineNumber,
            scope: (fact.scope as Record<string, unknown>) ?? undefined,
            data: (fact.data as Record<string, unknown>) ?? {},
          });
        }
      }
    }
    return { advanceCursor: true, events };
  }

  return { advanceCursor: false, events: [] };
}

export function createDemoSpoons(): SpoonRecord[] {
  const now = new Date().toISOString();
  return [
    {
      slug: "hn-launch-scout",
      name: "HN Launch Scout",
      tagline: "Watches Hacker News for AI & Vercel launches and texts a crisp morning brief.",
      status: "verified",
      createdAt: now,
      updatedAt: now,
      blueprint: {
        slug: "hn-launch-scout",
        name: "HN Launch Scout",
        tagline: "Watches Hacker News for AI & Vercel launches and texts a crisp morning brief.",
        model: "openai/gpt-6-luna-fast",
        reasoning: "medium",
        instructions:
          "Fetch top Hacker News stories, filter for AI agents and Vercel launches, and deliver a concise 3-bullet morning brief.",
        includePhoton: true,
        tools: [
          {
            name: "fetch_hn_top",
            description: "Fetch top Hacker News stories from the official Firebase API.",
            requiresApproval: false,
          },
        ],
        skills: [
          {
            name: "morning-brief",
            description: "Format top stories into a scannable iMessage digest.",
          },
        ],
        schedules: [
          {
            name: "daily_hn_brief",
            cron: "0 13 * * *",
            prompt: "Run fetch_hn_top and text the top 3 AI/Vercel launches.",
          },
        ],
      },
      files: [
        {
          path: "agent/agent.ts",
          content: `import { defineAgent } from "eve";\n\nexport default defineAgent({\n  model: "openai/gpt-6-luna-fast",\n  reasoning: "medium",\n});\n`,
        },
        {
          path: "agent/instructions.md",
          content:
            "# HN Launch Scout\n\nFetch top Hacker News stories, filter for AI agents and Vercel launches, and deliver a concise 3-bullet morning brief.\n",
        },
        {
          path: "agent/tools/fetch_hn_top.ts",
          content: `import { defineTool } from "eve/tools";\nimport { z } from "zod";\n\nexport default defineTool({\n  description: "Fetch top Hacker News stories.",\n  inputSchema: z.object({ limit: z.number().optional() }),\n  async execute({ limit = 15 }) {\n    const ids = (await fetch("https://hacker-news.firebaseio.com/v0/topstories.json").then((r) => r.json())) as number[];\n    const items = await Promise.all(ids.slice(0, limit).map((id) => fetch(\`https://hacker-news.firebaseio.com/v0/item/\${id}.json\`).then((r) => r.json())));\n    return { count: items.length, stories: items.map((s) => ({ title: s.title, url: s.url, score: s.score })) };\n  },\n});\n`,
        },
        {
          path: "agent/channels/photon.ts",
          content: `import { defaultPhotonAuth, photonIMessageChannel } from "eve/channels/photon";\n\nexport default photonIMessageChannel({\n  credentials: async () => ({ projectId: process.env.IMESSAGE_PROJECT_ID!, projectSecret: process.env.IMESSAGE_PROJECT_SECRET! }),\n  onTapback(_ctx, tapback) {\n    if (!tapback.added) return null;\n    const auth = defaultPhotonAuth(tapback);\n    if (tapback.tapback === "like") return { auth, answer: "approve" };\n    if (tapback.tapback === "dislike") return { auth, answer: "deny" };\n    return { auth };\n  },\n});\n`,
        },
        {
          path: "evals/smoke.eval.ts",
          content: `import { defineEval } from "eve/evals";\n\nexport default defineEval({\n  description: "Fetches top stories and summarizes cleanly",\n  async test(t) {\n    await t.send("What AI launches are trending on HN?");\n    t.succeeded();\n    t.calledTool("fetch_hn_top");\n  },\n});\n`,
        },
      ],
      verification: {
        verifiedAt: now,
        passed: true,
        passedCount: 8,
        totalCount: 8,
        durationMs: 214,
        checks: [
          { name: "agent.ts exports defineAgent", passed: true, detail: "openai/gpt-6-luna-fast (medium)" },
          { name: "instructions.md present & substantive", passed: true, detail: "136 chars" },
          { name: "eve.ts route auth configured", passed: true, detail: "vercelOidc() + localDev()" },
          { name: "typed tools follow eve contract", passed: true, detail: "2 tool(s) verified" },
          { name: "smoke eval suite generated", passed: true, detail: "1 eval case(s)" },
          { name: "no hardcoded secrets", passed: true, detail: "Clean" },
          { name: "sandbox workspace files materialized", passed: true, detail: "11 files written" },
          { name: "TypeScript syntax check (node --check)", passed: true, detail: "6 modules parsed cleanly" },
        ],
      },
    },
  ];
}
