import { defineChannel, DELETE, GET, POST } from "eve/channels";
import { localDev, routeAuth, vercelOidc } from "eve/channels/auth";
import { listPersistedRuns } from "../lib/runs";
import {
  deleteSpoon,
  getSpoon,
  listSpoons,
  resolveStorageMode,
  setActiveSpoon,
} from "../lib/spoons";

const forgeAuth = [vercelOidc(), localDev()];

async function authorize(request: Request): Promise<Response | null> {
  const result = await routeAuth(request, forgeAuth);
  if (result instanceof Response) {
    return result;
  }
  return null;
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
        storage: resolveStorageMode(),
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

      const slug = params.slug.trim().toLowerCase();
      const spoon = await getSpoon(slug);
      if (!spoon) {
        return Response.json({ ok: false, error: `Spoon "${slug}" not found.` }, { status: 404 });
      }
      return Response.json({ ok: true, spoon });
    }),

    POST("/eve/v1/forge/spoons/:slug/activate", async (request, { params }) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const slug = params.slug.trim().toLowerCase();
      const spoon = await setActiveSpoon(slug);
      if (!spoon) {
        return Response.json({ ok: false, error: `Spoon "${slug}" not found.` }, { status: 404 });
      }
      return Response.json({ ok: true, activeSlug: spoon.slug, spoon });
    }),

    DELETE("/eve/v1/forge/spoons/:slug", async (request, { params }) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const slug = params.slug.trim().toLowerCase();
      if (slug === "builder") {
        return Response.json(
          { ok: false, error: `Cannot delete built-in root agent "builder".` },
          { status: 400 },
        );
      }
      const deleted = await deleteSpoon(slug);
      if (!deleted) {
        return Response.json({ ok: false, error: `Spoon "${slug}" not found.` }, { status: 404 });
      }
      return Response.json({ ok: true, deletedSlug: deleted.slug, deletedName: deleted.name });
    }),

    GET("/eve/v1/forge/runs", async (request) => {
      const denied = await authorize(request);
      if (denied) return denied;

      const url = new URL(request.url);
      const agent = url.searchParams.get("agent") ?? undefined;
      const limitRaw = Number(url.searchParams.get("limit") ?? "40");
      const limit = Number.isFinite(limitRaw) ? limitRaw : 40;
      const runs = await listPersistedRuns({ agent, limit });
      return Response.json({ ok: true, runs });
    }),
  ],
});
