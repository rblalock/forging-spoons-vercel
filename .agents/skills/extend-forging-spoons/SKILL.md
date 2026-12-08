---
name: extend-forging-spoons
description: Practical recipes and eve@1.9.0 / Vercel Connect / tui-sdk gotchas for adding tools, connections, schedules, TUI features, or fixes to Forging Spoons.
---

# Extending Forging Spoons — Recipes & Gotchas

Read `forging-spoons-architecture` first for the file map. Follow these exact rules when editing or adding capabilities so `eve build`, `scriptc`, and Vercel deployments succeed on the first try.

## Hard-Won `eve@1.9.0` & Platform Gotchas

1. **`defineWorkflowTool` directives:**
   - The **first statement** of `execute` MUST be `"use workflow";`.
   - Any async side-effect helper (reading Blob, writing state, calling APIs) MUST be a top-level function whose first statement is `"use step";`.
   - Example: see `agent/tools/call_spoon.ts` and `agent/subagents/spoon_runner/tools/handoff_spoon.ts`.

2. **Connection filenames MUST be kebab-case:**
   - Files under `connections/` cannot contain underscores (`spoon-connections.ts` ✓, `spoon_connections.ts` ✗ — `eve build` rejects underscores).

3. **Vercel Blob explicit `storeId`:**
   - Always pass `storeId: process.env.EVE_MEMORY_BLOB_STORE_ID` (with `token` fallback) to `vercelBlob(...)` as in `agent/lib/spoons.ts` and `agent/lib/runs.ts`, otherwise serverless instances may not resolve the linked store.

4. **Vercel Connect OAuth (`autoProvision: true`) vs Non-DCR Servers:**
   - DCR-capable remote MCP servers (Todoist, Linear, Notion, Stripe, PostHog, Sentry, Supabase) auto-provision OAuth at runtime via `connect({ connector: uid, autoProvision: true })` — zero CLI or dashboard steps needed.
   - Non-DCR servers (like GitHub Copilot MCP) cannot auto-provision OAuth; guide users to either public REST APIs or a Vercel Connect API-Key connector in the Vercel dashboard (`https://vercel.com/d?to=/%5Bteam%5D/~/connect`).
   - Read-only MCP tool names (`find-*`, `get-*`, `list-*`, `search-*`, etc.) are auto-allowed in `spoon-connections.ts`; mutating tools remain gated behind human approval.

5. **`defineTool` & `noReply` shapes:**
   - `approval.prompt` in `defineTool` MUST be **synchronous** (cannot return a Promise).
   - `noReply` imported from `eve/tools/no_reply` is already a `ToolDefinition` object: `export default noReply;` (do NOT call `noReply()`).
   - `interaction.settled` accepted outcome string is `"accepted"` (not `"answered"`).

6. **Keep test files outside `agent/`:**
   - Put unit tests under `tests/` (or `tui/`), never inside `agent/`, so `eve build` does not try to bundle test modules into the Vercel function.

7. **Rebuilding the native TUI binary:**
   - Whenever you edit anything in `tui/`, rebuild with `npm run tui:build` (`scriptc build tui/app.ts -o dist/forging-spoons`) and run `npm run test:tui`.
   - Keep `agentServer`'s `allow` filter in `tui/app.ts` blocking `action.component !== "dialog"` so external MCP agents can never self-approve HITL or delete dialogs.

## Common Recipes

### Add a new root builder tool
1. Create `agent/tools/<snake_case_name>.ts` using `defineTool` (or `defineWorkflowTool` for durable multi-step calls).
2. Mention when to use it in `agent/instructions.md`.
3. Add a unit test in `tests/` and run `npm run typecheck && npm test && npm run build`.

### Add a new TUI feature or shortcut
1. Add state fields in `StudioState` (`tui/studio.ts`), key handling in `handleStudioKey`, and rendering in `renderStudio`.
2. Wire any network action callbacks in `tui/app.ts` and `tui/protocol.ts`.
3. Add a test in `tui/app.test.ts`, then run `npm run typecheck && npm run test:tui && npm run tui:build`.

### Deploy changes to Vercel
```bash
npm run typecheck && npm test && npm run build
npx eve deploy --non-interactive --yes
```
Never commit `.env.local`, `.vercel/`, `.forging-spoons/`, `spoons/`, or `dist/`.
