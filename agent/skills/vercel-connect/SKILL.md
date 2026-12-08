---
name: vercel-connect
description: Guide non-technical users through connecting authenticated services (OAuth, MCP servers, OpenAPI APIs, or API keys) to forged Spoons via the Vercel Connect dashboard — without ever pasting secrets into chat or hitting CLI 422 errors.
---

# Connecting Authenticated Services to Forged Spoons

Load this skill whenever a user asks to forge or update a Spoon that needs a login, OAuth sign-in, private workspace access, or an API key (e.g., Todoist, Linear, GitHub, Slack, Notion, Stripe, Google, PostHog, Sentry, Supabase, custom APIs).

## Golden Rules

1. **NEVER ask the user to paste passwords, OAuth tokens, or API keys into chat or iMessage.**
2. **ALWAYS use the Vercel Connect Dashboard browser flow as the primary setup path** — do NOT tell users to run `vercel connect create` or `eve integration connect` for OAuth services (Vercel Connect rejects CLI creation for OAuth connectors with `422: OAuth must be created via the dashboard browser flow`).
3. **Prefer public / zero-auth options first** when possible (e.g., public HN API, public GitHub REST API for public repos, public Vercel Docs MCP `https://docs.vercel.com/mcp`, public Context7 MCP `https://mcp.context7.com/mcp`).
4. **Always forge the Spoon first** so the user sees progress immediately, then send them the direct Vercel Connect dashboard link, and wire the UID via `update_spoon` as soon as they reply with it.

---

## Step-by-Step Playbook by Auth Type

### A. Public MCP or OpenAPI (No Login Needed)
Mount directly on the Spoon blueprint's `connections` array with `authMode: "none"` — works immediately with zero setup:
- Vercel Docs MCP: `url: "https://docs.vercel.com/mcp"`, `kind: "mcp"`, `authMode: "none"`
- Context7 Docs MCP: `url: "https://mcp.context7.com/mcp"`, `kind: "mcp"`, `authMode: "none"`

### B. OAuth SaaS / Authenticated MCP Server (Todoist, Linear, Notion, GitHub, Slack, Stripe, PostHog, Sentry, Supabase, etc.)
Vercel Connect handles encrypted OAuth token storage, consent, and automatic refresh. Once attached in the Vercel Dashboard, `eve` automatically sends a one-click sign-in link the first time the Spoon calls it — no secrets ever enter chat.

**Verified official MCP URLs:**
- Todoist: `https://ai.todoist.net/mcp`
- Linear: `https://mcp.linear.app/mcp`
- Notion: `https://mcp.notion.com/mcp`
- GitHub: `https://api.githubcopilot.com/mcp/`
- Stripe: `https://mcp.stripe.com`
- PostHog: `https://mcp.posthog.com/mcp`
- Sentry: `https://mcp.sentry.dev/mcp`
- Supabase: `https://mcp.supabase.com/mcp`

**What to tell the user (short, works on mobile iMessage & desktop, zero CLI required):**
1. Open the Vercel Connect dashboard:
   `https://vercel.com/d?to=/%5Bteam%5D/~/connect`
2. Click **Create Connector**, pick **`<Service>`** (or OAuth / MCP), and attach it to your **Forging Spoons** project.
3. Reply with the **connector UID** Vercel shows (for example `todoist/my-todoist` or `linear/my-linear`).
4. Once they reply with the UID:
   - Call `update_spoon({ slug, connections: [{ name, kind: "mcp", description, url, authMode: "vercel-connect-user", connectorUid: "<their-uid>", approval: "once" }] })`
   - Tell them to send their first request — Forging Spoons will send a **one-click Sign-In link** and automatically finish the turn once they authorize!

### C. Service Using an API Key (Custom REST APIs, Exa, Firecrawl, Weather APIs, etc.)
Never accept the key in chat! Give the user the zero-CLI dashboard flow:
1. Open `https://vercel.com/d?to=/%5Bteam%5D/~/connect` → **Create Connector** → **API Key**, paste the API key securely inside Vercel, and attach it to your **Forging Spoons** project.
2. Reply with the connector UID (e.g. `api-key/<name>`), and wire it onto the Spoon with `authMode: "vercel-connect-app"` and `connectorUid: "api-key/<name>"`.
   *(Alternatively, they can add an encrypted Environment Variable in Vercel Project Settings → Environment Variables, redeploy, and tell you the variable name for `authMode: "env-bearer"`.)*

### D. Scheduled Runs with OAuth Connections
Scheduled cron runs (`schedule__spoons__create`) cannot open an interactive sign-in prompt mid-run. When scheduling an OAuth-backed Spoon, remind the user to **run it once interactively first** to complete the one-time sign-in; every scheduled run afterward automatically reuses their saved Vercel Connect grant.
