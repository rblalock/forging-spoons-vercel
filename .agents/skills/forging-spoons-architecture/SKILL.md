---
name: forging-spoons-architecture
description: Complete architectural map of Forging Spoons (eve backend, dynamic Spoon runner, Vercel Blob/Connect/Sandbox/Schedules, cross-channel run sync, and native tui-sdk studio). Read this before exploring or modifying code in this repository.
---

# Forging Spoons — Repository Architecture

Forging Spoons is a meta-agent built on **eve@1.9.0** + **Vercel** (`AI Gateway`, `Sandbox`, `Blob`, `Connect`, `Workflows`, `Dynamic Schedules`, `OTel`) with a compiled native **Vercel Labs `tui-sdk`** terminal studio.

## Directory Map

### 1. Root Builder Agent (`agent/`)
- `agent/agent.ts` — Root agent config (model selection; preserve unless explicitly changing model).
- `agent/instructions.md` — Root `builder` behavior: forge → verify (8/8) → tapback-approved `ship_spoon` → live execution via `call_spoon`, plus routing rules for iMessage `[<slug>]` tags and quiet schedules.
- `agent/lib/spoons.ts` — Zod schemas (`SpoonBlueprintSchema`, `SpoonConnectionSpecSchema`, `RESERVED_SPOON_SLUGS`), file generator (`renderSpoonProject`), static validator (`validateSpoonFiles`), and durable persistence (`vercelBlob` using `EVE_MEMORY_BLOB_STORE_ID` on Vercel, `.forging-spoons/registry.json` locally).
- `agent/lib/runs.ts` — Persists up to 50 recent cross-channel runs, spans, and logs (`forging-spoons/runs-v1` in Vercel Blob or `.forging-spoons/runs.json` locally).
- `agent/memory/file.ts` — Per-user durable file memory backed by Vercel Blob (`eve/memory/file/vercel`).

### 2. Root Builder Tools (`agent/tools/`)
- `forge_spoon.ts` — Validates blueprint, persists draft Spoon, and writes project files into the session Sandbox at `spoons/<slug>/`.
- `verify_spoon.ts` — Runs static `validateSpoonFiles` + Sandbox checks (`node --check` on generated TS). Preserves `"live"`/`"deployed"` status when re-verifying edited live Spoons.
- `ship_spoon.ts` — Approval-gated (`👍` tapback on iMessage, modal in TUI). Promotes Spoon to `"live"` (zero redeploy) or optionally deploys standalone to Vercel.
- `update_spoon.ts` — Live edits instructions, tools, connections, schedules, or skills on an existing Spoon without re-forging from scratch.
- `delete_spoon.ts` — Approval-gated deletion of a forged Spoon.
- `call_spoon.ts` — Durable `defineWorkflowTool` (`"use workflow"` / `"use step"`) that activates a Spoon and runs `spoon_runner` on **that Spoon's own declared AI Gateway model**.
- `activate_spoon.ts`, `list_spoons.ts`, `read_spoon_file.ts`, `tapback.ts`, `no_reply.ts`, `workflow.ts` (QuickJS-WASM Code Mode).

### 3. Dynamic Forged Agent Runtime (`agent/subagents/spoon_runner/`)
Every forged Spoon runs inside `spoon_runner` with **zero redeployment**:
- `instructions.ts` — Dynamically injects the active Spoon's instructions, skills, and tool guidance.
- `tools/spoon_tools.ts` — `defineDynamic` mounting each Spoon's custom TypeScript tools (executed safely inside Vercel Sandbox).
- `connections/spoon-connections.ts` — `defineDynamic` mounting MCP/OpenAPI connections declared on the active Spoon via `connect({ connector, autoProvision: true })`. Uses smart approval policy: read-only MCP actions (`find-*`, `get-*`, `list-*`, `search-*`, etc.) run without approval nags, while mutating actions require human approval.
- `tools/handoff_spoon.ts` + `subagents/peer_spoon/` — Durable Spoon-to-Spoon handoffs with self-handoff guard and automatic active-Spoon restoration.
- `tools/workflow.ts` & `tools/no_reply.ts` — Code Mode and silent cron replies inside every forged Spoon.

### 4. Channels, Schedules & Instrumentation
- `agent/channels/eve.ts` — Fail-closed `[vercelOidc(), localDev()]` auth for `/eve/v1/session`.
- `agent/channels/forge.ts` — Auth-protected REST endpoints for the TUI: `GET /eve/v1/forge/status`, `GET /eve/v1/forge/spoons`, `GET/POST/DELETE /eve/v1/forge/spoons/:slug`, `GET /eve/v1/forge/runs`.
- `agent/channels/photon.ts` — Photon iMessage webhook (`/eve/v1/photon`), supports Vercel Connect (`PHOTON_CONNECT_ID`) or portable credentials, optional `PHOTON_ALLOWED_SENDERS`, `@<slug>` / auto-routing, and `👍`/`👎` tapback approvals.
- `agent/schedules/spoons.ts` — `defineDynamicSchedules` (`spoons`) with `quietIfNothingNew` + `no_reply` for silent polling monitors delivered back to Photon iMessage or `eve`.
- `agent/instrumentation/runs.ts` & `otel.ts` — Syncs every iMessage, Schedule, and TUI turn into `agent/lib/runs.ts` (matching parallel tool spans by `callId`) and exports OTel traces to Vercel Agent Runs.

### 5. Native Terminal Studio (`tui/`)
- `tui/app.ts` — Entrypoint, `--prod` (auto-reads `.env.local` OIDC + `.vercel/project.json`) / `--demo` / `--url` flags, 5s polling sync, and `agentServer` MCP (`forging-spoons mcp`) with human-in-the-loop dialogs locked away from AI actions.
- `tui/studio.ts` — Full terminal UI (`Chat` + `Agents` tabs, `Ctrl+T`/`Ctrl+P` agent cycling, eighth-block trace waterfall, scrollable Span Inspector modal on `Enter`/`i`, `d` delete confirm dialog, OAuth Sign-In dialog).
- `tui/protocol.ts` — Typed HTTP + NDJSON stream client for `/eve/v1/*`.
- `tui/app.test.ts` — Automated UI/state/dialog/MCP tests.

## Standard Verification Loop

```bash
npm run typecheck    # TypeScript check across agent/ and tui/
npm test             # Runs tests/spoons.test.ts AND tui/app.test.ts
npm run build        # Compiles eve app (.eve/ + .output/)
npm run tui:build    # Compiles standalone native binary dist/forging-spoons
npm run eval         # Runs evals/forge-and-verify.eval.ts
```
