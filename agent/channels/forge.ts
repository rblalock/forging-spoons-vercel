import { defineChannel, GET, POST } from "eve/channels";
import { localDev, routeAuth, vercelOidc } from "eve/channels/auth";
import { getSpoon, listSpoons, setActiveSpoon } from "../lib/spoons";

const forgeAuth = [vercelOidc(), localDev()];

async function authorize(request: Request): Promise<Response | null> {
  try {
    await routeAuth(request, forgeAuth);
    return null;
  } catch (err) {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 401;
    const message = err instanceof Error ? err.message : "Unauthorized";
    return Response.json({ ok: false, error: message }, { status });
  }
}

export default defineChannel({
  routes: [
    GET("/eve/v1/forge/status", async (request, { describe }) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const { activeSlug, spoons } = await listSpoons();
      const agent = await describe();
      const photonMode = process.env.PHOTON_CONNECT_ID
        ? "vercel-connect"
        : process.env.IMESSAGE_PROJECT_ID && process.env.IMESSAGE_PROJECT_SECRET
          ? "portable"
          : "unconfigured";

      return Response.json({
        ok: true,
        app: "Forging Spoons",
        runtime: process.env.VERCEL ? "vercel" : "local",
        region: process.env.VERCEL_REGION ?? "local",
        photon: {
          mode: photonMode,
          configured: photonMode !== "unconfigured",
          route: "/eve/v1/photon",
        },
        agent: {
          name: agent.name,
          tools: agent.tools.map((t) => t.name),
          skills: agent.skills.map((s) => s.name),
        },
        spoons: {
          count: spoons.length,
          activeSlug,
          verifiedCount: spoons.filter((s) => s.verification?.passed).length,
          deployedCount: spoons.filter((s) => s.status === "deployed").length,
        },
      });
    }),

    GET("/eve/v1/forge/spoons", async (request) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const { activeSlug, spoons } = await listSpoons();
      return Response.json({ ok: true, activeSlug, spoons });
    }),

    GET("/eve/v1/forge/spoons/:slug", async (request, { params }) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const spoon = await getSpoon(params.slug);
      if (!spoon) {
        return Response.json({ ok: false, error: `Spoon "${params.slug}" not found.` }, { status: 404 });
      }
      return Response.json({ ok: true, spoon });
    }),

    POST("/eve/v1/forge/spoons/:slug/activate", async (request, { params }) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const spoon = await setActiveSpoon(params.slug);
      if (!spoon) {
        return Response.json({ ok: false, error: `Spoon "${params.slug}" not found.` }, { status: 404 });
      }
      return Response.json({ ok: true, activeSlug: spoon.slug, spoon });
    }),
  ],
});
