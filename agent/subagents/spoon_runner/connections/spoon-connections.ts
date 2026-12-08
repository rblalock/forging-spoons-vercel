import { connect } from "@vercel/connect/eve";
import {
  defineDynamic,
  defineMcpClientConnection,
  defineOpenAPIConnection,
} from "eve/connections";
import { always, never, once } from "eve/tools/approval";
import { getActiveSpoon, type SpoonConnectionSpec } from "../../../lib/spoons";

function resolveApproval(mode: SpoonConnectionSpec["approval"]) {
  if (mode === "always") return always();
  if (mode === "never") return never();
  return once();
}

function resolveAuth(conn: SpoonConnectionSpec) {
  const uid = conn.connectorUid?.trim() || conn.name;
  if (conn.authMode === "vercel-connect-user") {
    return connect({
      connector: uid,
      autoProvision: true,
    });
  }
  if (conn.authMode === "vercel-connect-app") {
    return connect({
      connector: uid,
      principalType: "app",
      autoProvision: true,
    });
  }
  if (conn.authMode === "env-bearer" && conn.envVar) {
    const envVar = conn.envVar;
    return {
      principalType: "app" as const,
      getToken: async () => {
        const token = process.env[envVar]?.trim();
        if (!token) {
          throw new Error(
            `Missing environment variable ${envVar} for connection "${conn.name}".`,
          );
        }
        return { token };
      },
    };
  }
  return undefined;
}

/**
 * Dynamically mounts every MCP or OpenAPI connection declared on the active
 * forged Spoon — including Vercel Connect OAuth and API-key connectors — with
 * zero manual redeployment. Tokens stay strictly inside the runtime and never
 * enter model context.
 */
export default defineDynamic(async (ctx) => {
  const active = await ctx.memo("active-spoon-connections", async () => {
    const spoon = await getActiveSpoon();
    if (!spoon || !spoon.blueprint.connections || spoon.blueprint.connections.length === 0) {
      return null;
    }
    return {
      slug: spoon.slug,
      connections: spoon.blueprint.connections,
    };
  });

  if (!active || active.connections.length === 0) return null;

  const map: Record<
    string,
    ReturnType<typeof defineMcpClientConnection> | ReturnType<typeof defineOpenAPIConnection>
  > = {};

  for (const conn of active.connections as SpoonConnectionSpec[]) {
    const auth = resolveAuth(conn);
    const approval = resolveApproval(conn.approval);
    const instanceKey = auth ? `${active.slug}:${conn.name}` : undefined;

    if (conn.kind === "mcp") {
      map[conn.name] = defineMcpClientConnection({
        url: conn.url,
        description: conn.description,
        ...(auth ? { auth, instanceKey } : {}),
        approval,
      });
    } else {
      map[conn.name] = defineOpenAPIConnection({
        spec: conn.url,
        ...(conn.baseUrl ? { baseUrl: conn.baseUrl } : {}),
        description: conn.description,
        ...(auth ? { auth, instanceKey } : {}),
        approval,
      });
    }
  }

  return map;
});
