---
name: vercel-connect
description: Guide non-technical users through connecting authenticated services (OAuth, MCP servers, OpenAPI APIs, or API keys) to forged Spoons using native Vercel Connect or Vercel env vars — without ever pasting secrets into chat.
---

# Connecting Authenticated Services to Forged Spoons

Load this skill whenever a user asks to forge or update a Spoon that needs a login, OAuth sign-in, private workspace access, or an API key (e.g., Linear, GitHub, Slack, Notion, Stripe, Google, Todoist, PostHog, custom APIs).

## Golden Rules

1. **NEVER ask the user to paste passwords, OAuth tokens, or API keys into chat or iMessage.**
2. **Assume the user does NOT know Vercel Connect CLI commands or connector UIDs.** Always explain the exact steps in plain English, tailored to their channel (extra short on iMessage, copy-pasteable commands in the TUI).
3. **Prefer public / zero-auth options first** when possible (e.g., public HN API, public GitHub REST API for public repos, public Vercel Docs MCP `https://docs.vercel.com/mcp`, public Context7 MCP `https://mcp.context7.com/mcp`).
4. **Always forge the Spoon first** (or draft it cleanly) so the user sees progress immediately, then guide them through the one-time connection step, and offer to wire the UID via `update_spoon` as soon as they reply with it (or say "done").

---

## Step-by-Step Playbook by Auth Type

### A. Public MCP or OpenAPI (No Login Needed)
Mount directly on the Spoon blueprint's `connections` array with `authMode: "none"` — works immediately with zero setup:
- Vercel Docs MCP: `url: "https://docs.vercel.com/mcp"`, `kind: "mcp"`, `authMode: "none"`
- Context7 Docs MCP: `url: "https://mcp.context7.com/mcp"`, `kind: "mcp"`, `authMode: "none"`

### B. OAuth SaaS / Authenticated MCP Server (Linear, GitHub, Slack, Notion, Stripe, etc.)
Vercel Connect handles encrypted OAuth token storage, consent, and automatic refresh. Once a connector is attached to the user's Vercel project, `eve` automatically sends a one-click browser sign-in link the first time the Spoon calls it — no secrets ever enter chat.

**Known official MCP endpoints:**
- Linear: `https://mcp.linear.app/mcp`
- GitHub: `https://api.githubcopilot.com/mcp/`
- Notion: `https://mcp.notion.com/mcp`
- Stripe: `https://mcp.stripe.com`

**What to tell the user (keep it crystal-clear and jargon-free):**
1. Explain *why*: *"To connect `<Service>` safely without putting passwords or keys in chat, attach it once via Vercel Connect:"*
2. Give the **2-command CLI path** (works from their project folder):
   ```bash
   vercel connect create <service-or-mcp-host> --name <slug>
   vercel connect attach <returned-uid> --yes
   ```
   *(Or via the **Vercel Dashboard** → **Connect** → add the connector and attach it to their Forging Spoons project.)*
3. Ask them to reply with the **connector UID** printed by Vercel (for example `linear/my-linear` or `github/repo-buddy`).
4. Once they reply with the UID:
   - Call `update_spoon({ slug, connections: [{ name, kind: "mcp", description, url, authMode: "vercel-connect-user", connectorUid: "<their-uid>", approval: "once" }] })`
   - Tell them to send a test prompt — on the very first run, Forging Spoons will pause and show a **one-click Sign-In link** (in the TUI modal or over iMessage), and resume automatically once they authorize!

### C. Service Using an API Key (Todoist, Exa, Firecrawl, Weather APIs, custom REST APIs)
Never accept the key in chat! Give the user two safe Vercel-native options:

- **Option 1 — Vercel Connect API Key connector (recommended):**
  ```bash
  vercel connect create api-key --name <slug>
  vercel connect attach api-key/<slug> --yes
  ```
  Then attach it to the Spoon with `authMode: "vercel-connect-app"` and `connectorUid: "api-key/<slug>"`.

- **Option 2 — Encrypted Vercel Environment Variable (works for OpenAPI or Bearer APIs):**
  ```bash
  vercel env add <SERVICE_API_KEY> production
  npx eve deploy --non-interactive --yes
  ```
  Then attach it to the Spoon with `authMode: "env-bearer"` and `envVar: "<SERVICE_API_KEY>"`.
  *(If using a custom sandbox tool instead of an OpenAPI/MCP connection, remind the user that Sandbox scripts only receive explicitly passed env vars — prefer `defineOpenAPIConnection` or `defineMcpClientConnection` with `authMode: "env-bearer"` or Vercel Connect so secrets stay outside the Sandbox and out of model context!)*

### D. Scheduled Runs with OAuth Connections
Remember: scheduled cron runs (`schedule__spoons__create`) cannot open an interactive sign-in prompt mid-run. If a user schedules an OAuth-backed Spoon, remind them to **run it once interactively first** so they complete the one-time sign-in, and every scheduled run afterward will automatically reuse their saved Vercel Connect grant.
