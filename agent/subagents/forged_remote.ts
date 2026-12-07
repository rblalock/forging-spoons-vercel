import { defineDynamic, defineRemoteAgent } from "eve";
import { vercelOidc } from "eve/agents/auth";
import { getActiveSpoon } from "../lib/spoons";

/**
 * Dynamically mounts the active deployed Spoon's Vercel URL as a first-class
 * remote eve subagent authenticated via Vercel OIDC.
 */
export default defineDynamic(async (ctx) => {
  const remote = await ctx.memo("active-remote-spoon", async () => {
    const active = await getActiveSpoon();
    if (!active?.deployment?.url) return null;
    return {
      slug: active.slug,
      name: active.name,
      tagline: active.tagline,
      url: active.deployment.url,
    };
  });

  if (!remote) return null;

  return defineRemoteAgent({
    url: remote.url,
    description: `Delegate live tasks to the deployed remote eve agent "${remote.name}" (${remote.slug}): ${remote.tagline}`,
    auth: vercelOidc(),
  });
});
