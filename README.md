# Forging Spoons

> **A dynamic Vercel `eve` meta-agent that forges, verifies, activates, schedules, and runs brand-new `eve` agents ("Spoons") on demand — zero manual redeployment required. Driven from a native-compiling `tui-sdk` studio (`scriptc` + MCP) or over Photon iMessage with 👍 tapback approvals.**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Frblalock%2Fforging-spoons-vercel&project-name=forging-spoons&repository-name=forging-spoons)

Built for the **[eve Builder Challenge](https://eve.dev/challenge)**.

---

## How Dynamic Forging Works (Zero Manual Redeploy)

Text **Forging Spoons** over iMessage — or chat in the native terminal studio — and ask for any agent:

1. **Forge (`forge_spoon`)** — Designs a complete `eve@1.9.0` agent blueprint (`instructions.md`, typed TypeScript tools, skills, schedules, evals) and persists it durably (Vercel Blob on Vercel; `.forging-spoons/registry.json` locally).
2. **Verify (`verify_spoon`)** — Validates the `eve` contract and syntax-checks every generated TypeScript tool inside `eve`'s isolated **Sandbox**.
3. **Activate Live with HITL Approval (`ship_spoon`)** — Pauses durably for your explicit approval:
   - In the **Forging Spoons TUI**: interactive **Approval Dialog** (`Enter` to approve, `Esc` to deny)
   - On **Photon iMessage**: react with a **👍 tapback** to approve or **👎 tapback** to deny
   - Once approved, the Spoon goes **LIVE IMMEDIATELY inside your running Vercel deployment** — no manual `git push` or `eve deploy` needed! (Locally it also exports a standalone `spoons/<slug>/` repo if you ever want to eject it.)
4. **Run Real Forged Tools, Dynamic Connections, Handoffs & Schedules Immediately** —
   - **`call_spoon` & `spoon_runner`** (`agent/tools/call_spoon.ts`, `agent/subagents/spoon_runner/`): runs any forged Spoon on its own declared AI Gateway model using `defineDynamic` for **instructions**, **tools** (executed live inside Vercel Sandbox), **MCP & OpenAPI connections** (`spoon-connections.ts` with **Vercel Connect** OAuth / API-key auth so tokens never touch model context), **Code Mode (`workflow`)** for durable QuickJS-WASM orchestration, and **Spoon-to-Spoon handoffs (`handoff_spoon`)**.
   - **Dynamic Schedules (`agent/schedules/spoons.ts`)**: uses `defineDynamicSchedules` + `vercelScheduleProvider()` with `quietIfNothingNew` + `no_reply` so monitor Spoons stay silent when nothing changed and only text you over Photon iMessage when something actionable happens.
   - **Cross-Channel Live Observability (`agent/instrumentation/runs.ts` + `otel.ts`)**: captures every turn, span, approval, sign-in, and log across iMessage, Schedules, and TUI into Vercel Blob + Vercel Agent Runs — synced live to the TUI's `Agents → sessions & runs` view.
   - **`forged_remote`** (`agent/subagents/forged_remote.ts`): if you ever deploy a Spoon as its own standalone Vercel project, dynamically mounts it via `defineRemoteAgent({ auth: vercelOidc() })`.
5. **Native `tui-sdk` Studio + Agent-Native MCP (`tui/agent`)** — Built with Vercel Labs' [`tui-sdk.dev`](https://tui-sdk.dev/docs) and compiled to a standalone native binary via `scriptc`. Exposes `forging-spoons mcp` so other AI agents (`fx`, Claude Code, Codex) can `snapshot` and `act` on the running studio — while HITL approval dialogs stay locked to human input.

> **Your own account, your own credits:** Forging Spoons ships fail-closed with `[vercelOidc(), localDev()]`. Click **Deploy with Vercel** above (or clone & run `npx eve link && npx eve deploy`) so every user runs Forging Spoons on **their own** Vercel account and AI Gateway credits.

---

## Quick Start (Local — 60 Seconds)

Prerequisites: **Node.js 24+** (tested on Node 26) and a Vercel account (or AI provider key).

```bash
git clone https://github.com/rblalock/forging-spoons-vercel.git
cd forging-spoons-vercel
npm install
```

### 1. Start the `eve` agent backend

```bash
npm run dev:server
```

> Uses **Vercel AI Gateway** via your Vercel account (`vercel login` or `npx eve dev` → `/login`) — no separate provider API keys required.

### 2. Launch the Forging Spoons Native TUI (in a second terminal)

```bash
npm run tui
```

Or compile to a standalone native executable with `scriptc`:

```bash
npm run tui:build
./dist/forging-spoons          # connects to local eve dev (http://127.0.0.1:2000)
./dist/forging-spoons --prod   # auto-connects to your linked Vercel production URL + OIDC token
```

Want to preview the TUI offline without starting a server?

```bash
npm run tui -- --demo
```

### Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Tab` | Switch between **Chat** and **Agents** views |
| `Ctrl+T` / `Ctrl+P` | Quick-cycle forward / backward through agents directly in **Chat** |
| `Enter` | Send message / target selected agent in Chat / open full Span Inspector modal / confirm dialog |
| `Esc` | Return to `builder` in Chat / back out of run detail / close modal |
| `[` / `]` | Step through trace spans on a run's waterfall timeline |
| `d` | Delete selected forged agent on **Agents** (with confirmation) |
| `Ctrl+R` | Refresh agents, runs & status |
| `Ctrl+N` | Start a fresh session for the current agent |
| `Ctrl+C` | Quit |

---

## Connect Another AI Agent via MCP (`tui/agent`)

While `./dist/forging-spoons` (or `npm run tui`) is running in your terminal, connect `fx` or any MCP client to inspect and drive the live studio:

```bash
fx mcp add forging-spoons -- ./dist/forging-spoons mcp
```

External agents can query `snapshot` and run `act` across tabs and Spoons, while the HITL Approval Dialog is locked to human input.

---

## Enable Photon iMessage (Tapback Approvals)

Forging Spoons ships with `agent/channels/photon.ts` pre-wired for both **Vercel Connect** and portable credentials, plus `agent/tools/tapback.ts` and `onTapback` (👍 approves `ship_spoon`, 👎 denies).

**Option A — Vercel Connect (recommended):**
```bash
npx eve link
npx eve add channel/photon-imessage
npx eve deploy
```

**Option B — Portable credentials:**
Copy `.env.example` to `.env.local` and set `IMESSAGE_PROJECT_ID`, `IMESSAGE_PROJECT_SECRET`, and `IMESSAGE_WEBHOOK_SECRET`, then point your Photon webhook to `https://<your-deployment>/eve/v1/photon`.

---

## Deploy to Vercel & Connect the TUI Remotely

```bash
npx eve link
npx eve deploy
```

Route auth uses `[vercelOidc(), localDev()]`. To connect your local Forging Spoons TUI directly to your Vercel deployment using your Vercel OIDC token:

```bash
vercel env pull .env.local
npm run tui -- --url https://<your-project>.vercel.app --token "$VERCEL_OIDC_TOKEN"
```

---

## Verification & Tests

```bash
npm run typecheck   # TypeScript 7 strict check across agent/, evals/, and tui/
npm run test:tui    # Headless createTestApp + tui/agent + Spoon contract tests
npm run build       # Full eve production build + sandbox template prewarm
npm run tui:build   # Compile native standalone executable via scriptc
npm run eval        # Run eve eval suite (requires model auth)
```

---

## Project Layout

```text
agent/
├── agent.ts                        # Blacksmith model & reasoning config (Vercel AI Gateway)
├── instructions.md                 # Blacksmith persona & Forge→Verify→Approve→Ship loop
├── lib/spoons.ts                   # Blueprint schema, eve project codegen, validator & registry
├── skills/eve-authoring/SKILL.md   # On-demand eve@1.9.0 authoring reference
├── channels/
│   ├── eve.ts                      # [vercelOidc(), localDev()] HTTP channel
│   ├── forge.ts                    # Authenticated /eve/v1/forge/* routes for the TUI
│   └── photon.ts                   # Photon iMessage channel with 👍/👎 tapback HITL approvals
├── tools/
│   ├── forge_spoon.ts              # Generates a complete eve project + writes into Sandbox
│   ├── verify_spoon.ts             # Static contract + Sandbox syntax verification
│   ├── ship_spoon.ts               # HITL-gated materialize to spoons/<slug>/ + Vercel deploy
│   ├── list_spoons.ts              # Roster inspection
│   ├── read_spoon_file.ts          # File reader
│   ├── activate_spoon.ts           # Switch active Spoon
│   ├── tapback.ts                  # Photon iMessage tapback reactions
│   └── workflow.ts                 # eve Code Mode
└── subagents/
    ├── spoon_runner/               # Dynamic local specialist adopting the active Spoon
    └── forged_remote.ts            # defineDynamic + defineRemoteAgent (Vercel OIDC)
tui/
├── protocol.ts                     # Zero-dependency eve v27 NDJSON & Forge HTTP client
├── studio.ts                       # Multi-tab tui-sdk Craftsman Studio + HITL Approval Dialog
├── app.ts                          # Native-compiling CLI + tui/agent MCP server
└── app.test.ts                     # Headless createTestApp & Spoon codegen tests
evals/
├── evals.config.ts                 # eve eval configuration
└── forge-and-verify.eval.ts        # End-to-end Forge + Verify eval
```
