# Forging Spoons

**Text your phone to spin up a brand-new AI agent—and start using it 10 seconds later with zero redeploys.**

Forging Spoons is a meta-agent that **builds, verifies, activates, schedules, and runs new agents ("Spoons") on demand**. Text it over **iMessage** (or chat from its **native terminal studio**), approve the new agent with a **👍 tapback**, connect SaaS tools like Todoist or Linear with **one-click OAuth**, and watch every run's live trace waterfall stream straight into your terminal.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Frblalock%2Fforging-spoons-vercel&project-name=forging-spoons&repository-name=forging-spoons)

![Forging Spoons live demo — iMessage forging, 👍 tapback approval, zero-setup Vercel Connect OAuth, and native tui-sdk trace studio](docs/demo.gif)

Built for the **[eve Builder Challenge](https://eve.dev/challenge)**.

---

## Watch the 2-Minute Walkthrough

[![Watch the Forging Spoons 2-minute walkthrough — Text agents into existence](docs/video-poster.png)](https://youtu.be/ChCwkKa9s1k)

[Watch on YouTube →](https://youtu.be/ChCwkKa9s1k)

---

## What you can actually do with it

- **"Build me a Todoist agent that manages my tasks."** → Forges & sandbox-verifies `todoist-helper` (8/8 checks), asks for a **👍 tapback**, goes live immediately, auto-provisions Todoist OAuth via Vercel Connect with a one-click sign-in link, reads tasks with zero nags, and still asks before writing or deleting.
- **"Build an HN scout and a post drafter, then have the scout hand off the #1 AI story to the drafter."** → Forges both agents, runs custom TypeScript tools inside Vercel Sandbox, and coordinates them live via Spoon-to-Spoon handoffs (`handoff_spoon`) or parallel Code Mode workflows.
- **"Build a status watcher and check every 15 minutes—only text me if something is broken."** → Arms a real Vercel Dynamic Schedule with `quietIfNothingNew` + `no_reply` so silent checks never spam your phone, while every run still appears in your TUI trace timeline.
- **"Change your filters / update your instructions."** → Any forged agent can safely update its own instructions, tools, or MCP connections live via `update_spoon`—persisted straight to Vercel Blob.
- **Inspect & steer from your terminal—or let another AI agent drive the UI.** → Launch `./dist/forging-spoons --prod` to inspect iMessage, Schedule, and TUI traces side by side, swap between agents with `Ctrl+T`, or expose the studio over MCP (`forging-spoons mcp`) while human approval dialogs remain strictly locked to human input.

---

## Powered by Vercel & `eve`

Every layer of Forging Spoons leans directly on native Vercel and `eve@1.9.0` primitives:

- **`eve@1.9.0` Agent Framework** — Filesystem-first durable agent runtime (`defineAgent`, `defineDynamic`, `defineTool`, `defineWorkflowTool`, `defineRemoteAgent`, Skills, and `eve eval`).
- **Vercel AI Gateway** — Zero-key model routing authenticated via Vercel OIDC; each forged Spoon runs on its own declared model (e.g., `openai/gpt-6-luna-fast`, `anthropic/claude-opus-5.5`).
- **Vercel Sandbox** — Isolated verification (`node --check`) and live execution of dynamically forged TypeScript tools with zero manual redeployment.
- **Vercel Blob (`eve/memory/file/vercel`)** — Durable persistence for the live forged-agent registry (`forging-spoons/registry-v1`), cross-channel run/trace history (`forging-spoons/runs-v1`), and per-user file memory (`agent/memory/file.ts`).
- **Vercel Connect (`@vercel/connect/eve`)** — Zero-setup runtime OAuth auto-provisioning (`autoProvision: true`) for DCR-capable MCP servers (Todoist, Linear, Notion, Stripe, PostHog, Sentry, Supabase), encrypted API-key connectors, and Photon iMessage webhook triggers—tokens never enter LLM context.
- **Vercel Workflows & `eve` Code Mode** — Durable `"use workflow"` / `"use step"` tool execution (`call_spoon`, `handoff_spoon`) plus QuickJS-WASM Code Mode (`workflow({ mode: "execute", tools: true })`) inside both `builder` and every forged Spoon, surviving cold starts and long approval waits.
- **Vercel Dynamic Schedules & Queues (`defineDynamicSchedules` + `vercelScheduleProvider()`)** — Runtime cron and quiet monitor schedules (`no_reply`) delivered directly back to your Photon iMessage thread.
- **Vercel OIDC & Route Protection** — Fail-closed `[vercelOidc(), localDev()]` auth across `/eve/v1/session` and `/eve/v1/forge/*` so every user runs Forging Spoons on **their own** Vercel account and AI Gateway credits.
- **Vercel Agent Runs & OpenTelemetry (`eve/instrumentation` + `eve/instrumentation/otel`)** — Cloud OpenTelemetry trace export paired with `defineInstrumentation` syncing every iMessage, Schedule, and TUI turn into the terminal studio.
- **Vercel Labs `tui-sdk` + `scriptc` + `tui/agent` MCP** — Native-compiled terminal studio (`dist/forging-spoons`, ~5 MB standalone binary) with eighth-block waterfall traces, full scrollable Span Inspector modal, `Ctrl+T` agent cycling, and an agent-native MCP server (`forging-spoons mcp`).
- **Photon iMessage (`eve/channels/photon`)** — Text-to-forge workflow with `@<slug>` / automatic agent routing, `[<slug>]` reply tags, and `👍`/`👎` tapback human-in-the-loop approvals.

---

## Architecture

```mermaid
flowchart LR
  User["You (iMessage / Native TUI)"] -->|"Text + 👍 Tapback"| Photon["Photon iMessage<br/>/eve/v1/photon"]
  User -->|"./dist/forging-spoons --prod"| TUI["Native tui-sdk Studio<br/>(scriptc + tui/agent MCP)"]
  ExtAI["External AI Agent (fx / Claude / Codex)"] -.->|"MCP snapshot/act<br/>(HITL dialogs locked)"| TUI

  Photon --> Builder["Builder Agent (eve@1.9)<br/>Vercel AI Gateway + OIDC"]
  TUI -->|"NDJSON Stream + /eve/v1/forge/*"| Builder

  Builder -->|"forge_spoon / verify_spoon"| Sandbox["Vercel Sandbox<br/>(Verify & Run Forged Tools)"]
  Builder -->|"call_spoon / handoff_spoon"| Runner["Dynamic Spoon Runner<br/>(defineDynamic tools, MCP, Code Mode)"]
  Runner -->|"autoProvision: true"| Connect["Vercel Connect<br/>(OAuth MCP & API Keys)"]
  Builder -->|"schedule__spoons__create"| Sched["Vercel Dynamic Schedules<br/>(quiet no_reply monitors)"]
  Sched -->|"Scheduled turns"| Photon

  Builder <--> Blob["Vercel Blob<br/>(Spoons + Cross-Channel Runs + Memory)"]
  Builder --> OTel["Vercel Agent Runs / OTel<br/>+ defineInstrumentation"]
  OTel --> Blob
```

---

## Quick Start

> **Your own Vercel account, your own credits:** Forging Spoons ships fail-closed with `[vercelOidc(), localDev()]`. Click **Deploy with Vercel** above or deploy from your own clone so every turn runs on your own account.

### 1. Clone & install

```bash
git clone https://github.com/rblalock/forging-spoons-vercel.git
cd forging-spoons-vercel
npm install
```

### 2. Run locally (60 seconds)

```bash
# Terminal 1 — eve agent backend (uses Vercel AI Gateway via `npx eve link`)
npm run dev:server

# Terminal 2 — build & launch the native tui-sdk studio
npm run tui:build
./dist/forging-spoons
```

Want to preview the TUI offline without starting a backend?

```bash
./dist/forging-spoons --demo
```

### 3. Deploy to your own Vercel account & connect the TUI to production

```bash
npx eve link
npx eve add memory/file                  # durable Vercel Blob storage
npx eve deploy --non-interactive --yes   # deploys to https://<your-project>.vercel.app

# Launch the native TUI directly against your live Vercel production deployment
./dist/forging-spoons --prod
```

`--prod` automatically reads `VERCEL_OIDC_TOKEN` from `.env.local` and your production URL from `.vercel/project.json`.

### 4. Optional: Enable Photon iMessage

```bash
npx eve add channel/photon-imessage
```

Choose **Vercel Connect** during setup, note your generated Connect UID, restore our custom `@<slug>` router (`git checkout -- agent/channels/photon.ts`), set `PHOTON_CONNECT_ID` (and optionally `PHOTON_ALLOWED_SENDERS="+15551234567"`) in Vercel env vars, and redeploy with `npx eve deploy --non-interactive --yes`.

---

## Native TUI Shortcuts & Agent-Native MCP

| Key | Action |
| --- | --- |
| `Tab` | Switch between **Chat** and **Agents** views |
| `Ctrl+T` / `Ctrl+P` | Quick-cycle forward / backward through agents directly in **Chat** |
| `Enter` | Send message / target agent / open full **Span Inspector** modal / confirm dialog |
| `Esc` | Return to `builder` in Chat / back out of trace detail / close modal |
| `[` / `]` | Step through trace spans on a run's waterfall timeline |
| `d` | Delete selected forged agent on **Agents** (with confirmation) |
| `Ctrl+R` | Sync agents, cross-channel runs & status |
| `Ctrl+N` | Start a fresh session for the current agent |
| `Ctrl+C` | Quit |

### Drive the live TUI from another AI agent (`tui/agent`)

While `./dist/forging-spoons` is running, connect any MCP client (e.g., `fx`):

```bash
fx mcp add forging-spoons -- ./dist/forging-spoons mcp
```

External agents can inspect UI snapshots and navigate views, while **all approval and delete confirmation dialogs remain strictly locked to human input**.

---

## Verified Tests & Evals

```bash
npm run typecheck   # TypeScript strict check across agent/ and tui/
npm run build       # Full eve + Nitro production bundle
npm run test:tui    # 4/4 headless tui-sdk, MCP security lock, NDJSON & blueprint tests
npm run eval        # eve eval — forge-and-verify (4/4 gates passed)
```

---

## Repository Layout

```text
agent/
├── agent.ts                             # Root Blacksmith agent config
├── instructions.md                      # Zero-deploy forging, handoff & routing craft
├── lib/
│   ├── spoons.ts                        # Zod blueprints, project renderer & Blob registry
│   └── runs.ts                          # Cross-channel run & span store (Vercel Blob + local)
├── instrumentation/
│   ├── runs.ts                          # defineInstrumentation syncing iMessage/Schedule/TUI runs
│   └── otel.ts                          # OpenTelemetry / Vercel Agent Runs policy
├── channels/
│   ├── eve.ts                           # Fail-closed [vercelOidc(), localDev()] HTTP stream
│   ├── forge.ts                         # /eve/v1/forge/{status,spoons,runs} API
│   └── photon.ts                        # Photon iMessage + @slug auto-routing + 👍/👎 tapbacks
├── memory/file.ts                       # Durable per-principal Vercel Blob file memory
├── schedules/spoons.ts                  # Vercel Dynamic Schedules + quiet no_reply monitors
├── skills/
│   ├── eve-authoring/SKILL.md           # Idiomatic eve@1.9 authoring patterns
│   └── vercel-connect/SKILL.md          # Zero-setup OAuth autoProvision & API-key guide
├── tools/                               # forge_spoon, verify_spoon, ship_spoon, call_spoon,
│                                        # update_spoon, delete_spoon, workflow, no_reply, tapback
└── subagents/
    ├── spoon_runner/                    # Dynamic runner: tools, MCP/OpenAPI connections,
    │   ├── connections/spoon-connections.ts   # Vercel Connect autoProvision + smart read-only policy
    │   ├── tools/{spoon_tools,workflow,handoff_spoon,no_reply}.ts
    │   └── subagents/peer_spoon/        # Nested Spoon-to-Spoon handoff executor
    └── forged_remote.ts                 # Dynamic defineRemoteAgent for standalone Vercel Spoons
tui/
├── app.ts                               # Native scriptc entrypoint (--prod, --demo, MCP server)
├── studio.ts                            # Monochrome Chat + Agents waterfall studio
├── protocol.ts                          # Zero-dependency eve v27 NDJSON & Forge HTTP client
└── app.test.ts                          # Headless createTestApp + MCP guard + blueprint tests
evals/
├── evals.config.ts
└── forge-and-verify.eval.ts             # Live eve eval verifying forge + sandbox check gates
```
