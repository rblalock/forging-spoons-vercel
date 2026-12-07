---
name: eve-authoring
description: Idiomatic Vercel eve@1.9.0 authoring patterns for forging runnable Spoons (agents, tools, approvals, schedules, Photon iMessage, evals).
---

# Authoring Idiomatic `eve` Agents ("Spoons")

Every forged Spoon is a standalone, runnable `eve` project with this structure:

```text
<slug>/
├── package.json              # type: "module", eve ^1.9.0, zod, ai, typescript
├── tsconfig.json
├── README.md
├── agent/
│   ├── agent.ts              # export default defineAgent({ model, reasoning })
│   ├── instructions.md       # Always-on system prompt
│   ├── channels/
│   │   ├── eve.ts            # eveChannel({ auth: [vercelOidc(), localDev()] })
│   │   └── photon.ts         # Optional Photon iMessage channel + tapback approvals
│   ├── tools/*.ts            # export default defineTool({ description, inputSchema, approval?, execute })
│   ├── skills/*/SKILL.md     # Optional on-demand procedural skills
│   └── schedules/*.ts        # Optional recurring cron jobs with defineSchedule
└── evals/
    ├── evals.config.ts       # export default defineEvalConfig({})
    └── smoke.eval.ts         # export default defineEval({ description, test })
```

## Tool Authoring Rules

- Use `snake_case` tool names (e.g., `fetch_hn_stories`, `check_site_health`).
- Implementations run inside `async execute(input, ctx)` with Node 26 global `fetch`.
- Always return plain JSON-serializable objects (`{ ok: true, ... }`), never `Map`, `Set`, or `Date` instances.
- Never hardcode API keys or secrets; read optional keys via `process.env.MY_KEY` and return a helpful message if unset.
- Set `requiresApproval: true` on any tool with external side effects (sending messages, opening PRs, deploying, mutating external state).
- Prefer public, zero-auth APIs when possible (Hacker News Firebase API, GitHub public API, Open-Meteo, RSS/Atom feeds, HTTP status checks) so forged Spoons work immediately out of the box!

## Models

- Default to `"openai/gpt-6-luna-fast"` (routes through Vercel AI Gateway with zero extra API keys via Vercel OIDC / `eve login`).
- For deep reasoning or coding Spoons, `"anthropic/claude-opus-5.5"` or `"openai/gpt-6-luna-fast"` with `reasoning: "high"` work cleanly.
