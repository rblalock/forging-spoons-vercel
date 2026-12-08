# eve Agent App

This project uses the eve framework: an agent is a directory of files under `agent/`, and eve compiles and runs it.

For a content-only change to the root agent's identity, purpose, tone, or response guidelines, edit its existing authored instructions. Fresh projects use `agent/instructions.md`; a project may instead use `agent/instructions.ts` or files under `agent/instructions/`. You do not need to read the framework docs for a content-only instructions change. A fresh project already has its selected model in `agent/agent.ts`; preserve that file unless the user asks to change the model.

## Read the docs before writing code

```sh
ls node_modules/eve/docs
```

Start with `docs/README.md`: it maps each task to the page that covers it. Read the relevant page before authoring tools, connections, channels, skills, subagents, schedules, or deployment; check `docs/API-INDEX.md` when you need an exact `eve/*` subpath or exported symbol instead of inspecting `node_modules/eve/dist/`. In a workspace or local package install, resolve the installed `eve` package location first. If the package docs are missing, use https://eve.dev/docs.

Use a bounded authoring loop:

1. Read the relevant page and inspect only files you will modify or need to imitate.
2. Stop discovery once the file location, imports, and definition shape are clear. Implement the smallest complete behavior the user requested.
3. Run one narrow verification. Expand investigation only when it fails or the request needs project-specific details.

Follow links or inspect public types only when the routed page leaves the task unanswered. Do not recursively glob `node_modules`, enumerate the entire docs tree, or read unrelated scaffold files when the direct path is known. Package-manager links can hide files from recursive glob tools even though direct reads work.

Keep the bundle small: import SDK clients inside the functions that use them, and keep one version of each dependency. See `docs/guides/deployment/index.md#keep-the-bundle-small`.

## Prefer an existing integration

When a task names an external product or service, search the registry before implementing its integration. For a generic capability, author a tool instead.

```sh
eve registry search <query> --json
eve registry view <item>
```

Prefer items whose `implementation` is `native`; use Chat SDK adapters when no native channel fits. `registry view` links the item's documentation.

Install without driving interactive prompts:

```sh
eve add <item> --non-interactive
```

Exit code 0 means setup completed, 1 failed, and 2 needs an answer or a prerequisite. On exit 2, run the `next.command` from the final NDJSON event. For a non-secret question, replace its `<JSON value>` answer placeholder with the answer you collected; string values need JSON quotes. Never pass a secret in `--answer`. See `docs/install-integrations.mdx` for setup prerequisites.

## Use eve for Vercel operations

Use eve to link and deploy Vercel projects:

```sh
eve link --non-interactive --project <name-or-id> [--team <team-id-or-slug>]
eve deploy --non-interactive --yes [--project <name-or-id>]
```

A setup may report `eve link` as a prerequisite; run it, then retry the continuation. When a completed setup event has `deploymentRequired: true`, run the `next` command it reports.

## Validate the change

Run the validation the task requests. When it does not establish the behavior you changed, run the narrowest relevant check.

---

## Forging Spoons Project Guide

Before making non-trivial edits to Forging Spoons, read the repository's contributor skills:
- `.agents/skills/forging-spoons-architecture/SKILL.md` — full codebase map (`agent/`, dynamic `spoon_runner`, Vercel Blob/Connect/Schedules, instrumentation, and `tui/`).
- `.agents/skills/extend-forging-spoons/SKILL.md` — recipes and `eve@1.9.0` / Vercel Connect / `scriptc` gotchas.

### Project Commands

```sh
npm run typecheck    # Type-check agent/ and tui/
npm test             # Run unit tests (tests/spoons.test.ts + tui/app.test.ts)
npm run build        # Compile eve app (.eve/ + .output/)
npm run tui:build    # Compile native TUI binary -> dist/forging-spoons
npm run eval         # Run live eve eval (evals/forge-and-verify.eval.ts)
npm run dev:server   # Local eve server on :2000
./dist/forging-spoons --prod   # Launch TUI pointed at linked Vercel prod
./dist/forging-spoons --demo   # Offline TUI demo mode
```

### Repo Hygiene

- Never commit `.env.local`, `.vercel/`, `.forging-spoons/`, `spoons/`, `dist/`, or any secrets/tokens.
- Keep unit tests in `tests/` or `tui/` (never inside `agent/`) so `eve build` does not bundle test files.
- Always keep human-in-the-loop dialogs (`dialog`, `hitl-approval`, `approval-options`) locked in `tui/app.ts`'s `agentServer` allow-list.
