---
name: vercel-connect
description: Guide non-technical users through connecting authenticated services (OAuth, MCP servers, OpenAPI APIs, or API keys) to forged Spoons using native Vercel Connect or Vercel env vars — without ever pasting secrets into chat.
---

# Connecting Authenticated Services to Forged Spoons

Load this skill whenever a user asks to forge or update a Spoon that needs a login, OAuth sign-in, private workspace access, or an API key (e.g., Todoist, Linear, GitHub, Slack, Notion, Stripe, Google, PostHog, Sentry, Supabase, custom APIs).

## Golden Rules

1. **NEVER ask the user to paste passwords, OAuth tokens, or API keys into chat or iMessage.**
2. **NEVER assume `vercel` is installed globally on the user's `PATH`.** Always use **`npx eve integration connect ...`** or **`npx vercel ...`** (and also offer the zero-CLI **Vercel Dashboard → Connect** option).
3. **Prefer public / zero-auth options first** when possible (e.g., public HN API, public GitHub REST API for public repos, public Vercel Docs MCP `https://docs.vercel.com/mcp`, public Context7 MCP `https://mcp.context7.com/mcp`).
4. **Always forge the Spoon first** so the user sees progress immediately, then guide them through the single connection step, and wire the UID via `update_spoon` as soon as they reply with it (or say `"done"`).

---

## Step-by-Step Playbook by Auth Type

### A. Public MCP or OpenAPI (No Login Needed)
Mount directly on the Spoon blueprint's `connections` array with `authMode: "none"` — works immediately with zero setup:
- Vercel Docs MCP: `url: "https://docs.vercel.com/mcp"`, `kind: "mcp"`, `authMode: "none"`
- Context7 Docs MCP: `url: "https://mcp.context7.com/mcp"`, `kind: "mcp"`, `authMode: "none"`

### B. Official Vercel Connect MCP Services (One-Command Setup!)
Vercel Connect handles encrypted OAuth token storage, consent, and automatic refresh. Once attached, `eve` automatically sends a one-click browser sign-in link the first time the Spoon calls it — no secrets ever enter chat.

**Verified official MCP URLs & `eve integration connect` service IDs:**
| Service | MCP URL | One-command setup (creates & attaches!) |
| --- | --- | --- |
| Todoist | `https://ai.todoist.net/mcp` | `npx eve integration connect todoist todoist todoist` |
| Linear | `https://mcp.linear.app/mcp` | `npx eve integration connect linear mcp.linear.app linear` |
| Notion | `https://mcp.notion.com/mcp` | `npx eve integration connect notion mcp.notion.com notion` |
| Stripe | `https://mcp.stripe.com` | `npx eve integration connect stripe stripe stripe` |
| PostHog | `https://mcp.posthog.com/mcp` | `npx eve integration connect posthog posthog posthog` |
| Sentry | `https://mcp.sentry.dev/mcp` | `npx eve integration connect sentry sentry sentry` |
| Supabase | `https://mcp.supabase.com/mcp` | `npx eve integration connect supabase supabase supabase` |
| GitHub | `https://api.githubcopilot.com/mcp/` | `npx vercel connect create github --name github && npx vercel connect attach <UID> --yes` |

*(Other supported official `eve` registry connections include: `airtable`, `brex`, `clickhouse`, `coda`, `datadog`, `exa`, `firecrawl`, `honeycomb`, `make`, `miro`, `neon`, `netlify`, `planetscale`, `sanity`, `shopify`, `tavily`, `ticktick`, `upstash`, `vercel`, `webflow`, `zapier`.)*

**What to tell the user (keep it crisp, mobile-friendly on iMessage, zero jargon):**
1. Explain *why*: *"To connect `<Service>` safely without sending passwords or keys in chat, run one command from your project folder (or add `<Service>` in Vercel Dashboard → Connect):"*
2. Give the **exact single command** using `npx` (never bare `vercel`!):
   ```bash
   npx eve integration connect <slug> <service> <slug>
   ```
   *(If the service isn't in the table above, use `npx vercel connect create <service> --name <slug>` followed by `npx vercel connect attach <UID> --yes`.)*
3. Ask them to reply with the **connector UID** printed (or just `"done"` if it matched `<slug>`).
4. Once they reply:
   - Call `update_spoon({ slug, connections: [{ name, kind: "mcp", description, url, authMode: "vercel-connect-user", connectorUid: "<their-uid>", approval: "once" }] })`
   - Tell them to send their first request — Forging Spoons will send a **one-click Sign-In link** (in the TUI modal or over iMessage) and automatically finish the turn once they authorize!

### C. Service Using an API Key (Custom REST APIs, Exa, Firecrawl, Weather APIs, etc.)
Never accept the key in chat! Give the user two safe Vercel-native options (always using `npx`):

- **Option 1 — Vercel Connect API Key connector (recommended):**
  ```bash
  npx vercel connect create api-key --name <slug>
  npx vercel connect attach api-key/<slug> --yes
  ```
  Then attach it to the Spoon with `authMode: "vercel-connect-app"` and `connectorUid: "api-key/<slug>"`.

- **Option 2 — Encrypted Vercel Environment Variable (works for OpenAPI or Bearer APIs):**
  ```bash
  npx vercel env add <SERVICE_API_KEY> production
  npx eve deploy --non-interactive --yes
  ```
  Then attach it to the Spoon with `authMode: "env-bearer"` and `envVar: "<SERVICE_API_KEY>"`.

### D. Scheduled Runs with OAuth Connections
Scheduled cron runs (`schedule__spoons__create`) cannot open an interactive sign-in prompt mid-run. When scheduling an OAuth-backed Spoon, remind the user to **run it once interactively first** to complete the one-time sign-in; every scheduled run afterward automatically reuses their saved Vercel Connect grant.
