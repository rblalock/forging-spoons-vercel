---
name: vercel-connect
description: Connect OAuth MCP servers automatically with zero user setup via Vercel Connect autoProvision, and guide API-key-only services through the Vercel Connect Dashboard without ever asking for secrets in chat.
---

# Connecting Authenticated Services to Forged Spoons

Load this skill whenever a user asks to forge or update a Spoon that needs a login, OAuth sign-in, private workspace access, or an API key (e.g., Todoist, Linear, Notion, Stripe, PostHog, Sentry, Supabase, GitHub, custom APIs).

## Golden Rules

1. **NEVER ask the user to paste passwords, OAuth tokens, or API keys into chat or iMessage.**
2. **NEVER tell the user to run CLI commands (`vercel connect create`, `eve integration connect`, etc.) for OAuth services.** Forging Spoons runs `@vercel/connect` with **`autoProvision: true`**, which automatically provisions and attaches managed OAuth MCP connectors on the user's Vercel project at runtime — **zero CLI and zero dashboard setup required!**
3. **Prefer public / zero-auth options first** when no private data is needed (e.g., HN API, public GitHub API, Vercel Docs MCP `https://docs.vercel.com/mcp`, Context7 MCP `https://mcp.context7.com/mcp`).

---

## Playbook by Auth Type

### A. Public MCP or OpenAPI (Zero Setup, No Login)
Mount directly in `connections` with `authMode: "none"`:
- Vercel Docs MCP: `url: "https://docs.vercel.com/mcp"`, `kind: "mcp"`, `authMode: "none"`
- Context7 Docs MCP: `url: "https://mcp.context7.com/mcp"`, `kind: "mcp"`, `authMode: "none"`

### B. OAuth MCP Services (Zero Manual Setup — Auto-Provisioned!)
Forging Spoons mounts every `authMode: "vercel-connect-user"` connection with `connect({ connector, autoProvision: true })`. On the very first call, Vercel Connect automatically provisions the OAuth connector on the deployment's Vercel project and sends the user a **one-click Sign-In link** straight in iMessage or the TUI — then resumes automatically once they tap Authorize!

**Verified OAuth MCP endpoints that support automatic zero-setup (`autoProvision: true`):**
- Todoist: `name: "todoist"`, `url: "https://ai.todoist.net/mcp"`, `authMode: "vercel-connect-user"`, `connectorUid: "todoist"`
- Linear: `name: "linear"`, `url: "https://mcp.linear.app/mcp"`, `authMode: "vercel-connect-user"`, `connectorUid: "linear"`
- Notion: `name: "notion"`, `url: "https://mcp.notion.com/mcp"`, `authMode: "vercel-connect-user"`, `connectorUid: "notion"`
- Stripe: `name: "stripe"`, `url: "https://mcp.stripe.com"`, `authMode: "vercel-connect-user"`, `connectorUid: "stripe"`
- PostHog: `name: "posthog"`, `url: "https://mcp.posthog.com/mcp"`, `authMode: "vercel-connect-user"`, `connectorUid: "posthog"`
- Sentry: `name: "sentry"`, `url: "https://mcp.sentry.dev/mcp"`, `authMode: "vercel-connect-user"`, `connectorUid: "sentry"`
- Supabase: `name: "supabase"`, `url: "https://mcp.supabase.com/mcp"`, `authMode: "vercel-connect-user"`, `connectorUid: "supabase"`

**Important exception — GitHub (`https://api.githubcopilot.com/mcp/`):**
- GitHub does **NOT** support OAuth Dynamic Client Registration, so `autoProvision: true` will fail on GitHub MCP! **Never** promise one-click automatic sign-in for GitHub.
- Instead, for GitHub Spoons:
  1. If the user only needs **public repos**, forge a zero-auth Sandbox tool using GitHub's public REST API (`https://api.github.com/...`) so it works immediately with zero login!
  2. If the user needs **private repos / their own PRs**, connect GitHub MCP (`https://api.githubcopilot.com/mcp/`) with `authMode: "vercel-connect-app"` and tell them the simplest no-OAuth-app path: generate a read-only GitHub Personal Access Token (`https://github.com/settings/personal-access-tokens/new`), save it as an **API Key** connector in Vercel Connect (`https://vercel.com/d?to=/%5Bteam%5D/~/connect` → Create Connector → **API Key** → attach to their project), and reply with its UID (e.g. `api-key/github`).

**What to do & tell the user:**
1. Forge the Spoon with `connections: [{ name, kind: "mcp", description, url, authMode: "vercel-connect-user", connectorUid: name, approval: "once" }]`, verify it, and activate it via `ship_spoon`.
2. **Do NOT give them any CLI commands or dashboard homework!** Simply tell them:
   *"`<Name>` is live! Send your first request (e.g. `@<slug> ...`) — Vercel Connect will automatically send you a one-click sign-in link, and once you authorize it'll finish your request."*
3. **Only if a live call later fails** with `ConnectorSetupRequiredError` or says the provider doesn't support auto-provisioning: then direct them to the Vercel Connect Dashboard (`https://vercel.com/d?to=/%5Bteam%5D/~/connect`) to attach the connector and reply with its UID.

### C. Static API-Key-Only Services (No OAuth MCP)
Never accept the key in chat! Give the user the zero-CLI browser flow:
1. Open `https://vercel.com/d?to=/%5Bteam%5D/~/connect` → **Create Connector** → **API Key**, save the key securely in Vercel, and attach it to their Forging Spoons project.
2. Reply with the connector UID (e.g. `api-key/<name>`), then call `update_spoon` with `authMode: "vercel-connect-app"` and `connectorUid: "api-key/<name>"`.

### D. Scheduled Runs with OAuth Connections
Scheduled runs (`schedule__spoons__create`) cannot open an interactive sign-in prompt mid-cron. Remind the user to send **one interactive message first** so they complete the one-click sign-in; every scheduled run afterward automatically reuses their saved Vercel Connect grant.
