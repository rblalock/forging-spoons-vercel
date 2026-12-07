# Forging Spoons

> **An `eve` meta-agent that forges, verifies, ships, and runs brand-new Vercel `eve` agents ("Spoons") — controlled from a native-compiling `tui-sdk` studio (`scriptc`) or over Photon iMessage with 👍 tapback approvals.**

Built for the **[eve Builder Challenge](https://eve.dev/challenge)**.

---

## What It Does

Ask **Forging Spoons** ("The Blacksmith") in plain English — from the native terminal studio OR by texting it over iMessage — to build you an `eve` agent:

1. **Forge (`forge_spoon`)** — Designs and generates a complete, standalone, idiomatic `eve@1.9.0` repository (`agent.ts`, `instructions.md`, typed Zod tools, optional `photon.ts` iMessage channel, schedules, skills, and `evals/smoke.eval.ts`) and syncs it into `eve`'s live **Sandbox**.
2. **Verify (`verify_spoon`)** — Runs `eve` contract validation plus live Sandbox syntax & integrity checks before anything ships.
3. **Human-in-the-Loop Ship (`ship_spoon`)** — Pauses durably for your explicit approval:
   - In the **Forging Spoons TUI**: interactive **Approval Dialog** (`Enter` to approve, `Esc` to deny)
   - On **Photon iMessage**: react with a **👍 tapback** to approve or **👎 tapback** to deny
   - Materializes a ready-to-run `eve` project into `./spoons/<slug>/` and optionally deploys it straight to Vercel!
4. **Test-Drive & Delegate Live** — Immediately delegates to your newly forged Spoon via:
   - **`spoon_runner`** (`agent/subagents/spoon_runner/`): uses `defineDynamic` (`eve/instructions`) to adopt the active Spoon's persona and instructions locally.
   - **`forged_remote`** (`agent/subagents/forged_remote.ts`): uses `defineDynamic` + `defineRemoteAgent({ auth: vercelOidc() })` to call deployed Spoons on Vercel as first-class remote subagents!
5. **Native `tui-sdk` Studio + Agent-Native MCP (`tui/agent`)** — Built with Vercel Labs' [`tui-sdk.dev`](https://tui-sdk.dev/docs) and compiled to a standalone native binary via `scriptc`. Exposes `forging-spoons mcp` so other AI agents (`fx`, Claude Code, Codex) can `snapshot` and `act` on the running studio — while `allow: (action) => action.component !== "dialog"` keeps HITL approvals strictly human-only.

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
./dist/forging-spoons
```

Want to preview the TUI offline without starting a server?

```bash
npm run tui -- --demo
```

### Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Enter` | Send prompt / confirm approval |
| `Ctrl+1` / `Ctrl+2` / `Ctrl+3` | Send starter forge prompts (HN Scout, Uptime Sentinel, Release Brief) |
| `F1` / `F2` / `F3` | Switch tabs (**Forge** / **Spoons** / **Trace**) |
| `Ctrl+T` (on Spoons tab) | Test-drive selected Spoon via `spoon_runner` |
| `Ctrl+R` | Refresh Forge status & Spoon roster |
| `Ctrl+N` | Start a fresh session |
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
