import { connectPhotonCredentials } from "@vercel/connect/eve";
import { defaultPhotonAuth, photonIMessageChannel } from "eve/channels/photon";
import { listSpoons } from "../lib/spoons";

/**
 * Photon iMessage channel for Forging Spoons.
 *
 * Works two ways out of the box:
 * 1. Vercel Connect: set PHOTON_CONNECT_ID (e.g. "photon/forging-spoons") or run
 *    `npx eve add channel/photon-imessage`.
 * 2. Portable credentials: set IMESSAGE_PROJECT_ID, IMESSAGE_PROJECT_SECRET,
 *    and IMESSAGE_WEBHOOK_SECRET in `.env.local` / Vercel env vars.
 *
 * Optional sender guard: set PHOTON_ALLOWED_SENDERS as a comma-separated list of
 * phone numbers or emails (e.g. "+15551234567,me@icloud.com") so only authorized
 * senders can trigger turns on your deployment.
 *
 * Routing on a single iMessage number:
 * - Explicit: start a text with `@<slug>` (e.g. `@hn-launch-scout what's new?`)
 *   or `@builder` to target that agent directly.
 * - Automatic: text naturally and the router picks the matching forged agent
 *   (or builder for creating new agents) and prefixes replies with `[<slug>]`.
 */
const connectId = process.env.PHOTON_CONNECT_ID?.trim();

function isAllowedSender(candidates: Array<string | undefined | null>): boolean {
  const raw = process.env.PHOTON_ALLOWED_SENDERS?.trim();
  if (!raw) return true;
  const allowed = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  return candidates.some((c) => {
    const normalized = c?.trim().toLowerCase();
    return Boolean(normalized && allowed.includes(normalized));
  });
}

function parseExplicitTarget(text: string): string | null {
  const match = text.trim().match(/^[@/]([a-z0-9][a-z0-9-]{1,40})\b/i);
  return match?.[1]?.toLowerCase() ?? null;
}

export default photonIMessageChannel({
  credentials: connectId
    ? connectPhotonCredentials(connectId)
    : async () => {
        const projectId = process.env.IMESSAGE_PROJECT_ID;
        const projectSecret = process.env.IMESSAGE_PROJECT_SECRET;
        if (!projectId || !projectSecret) {
          throw new Error(
            "Photon iMessage is not configured yet. Run `npx eve add channel/photon-imessage` or set IMESSAGE_PROJECT_ID and IMESSAGE_PROJECT_SECRET.",
          );
        }
        return { projectId, projectSecret };
      },
  webhookSecret: process.env.IMESSAGE_WEBHOOK_SECRET,
  userName: "Forging Spoons",
  async onMessage(_ctx, message) {
    if (message.author.isBot) return null;
    if (
      !isAllowedSender([
        message.author.userId,
        message.author.userName,
        message.author.fullName,
      ])
    ) {
      return null;
    }

    const auth = defaultPhotonAuth(message);
    const { activeSlug, spoons } = await listSpoons();
    const explicit = parseExplicitTarget(message.text ?? "");
    const rosterSummary =
      spoons.length > 0
        ? spoons
            .map(
              (s) =>
                `- ${s.slug} (${s.status}${s.slug === activeSlug ? ", active" : ""}): ${s.tagline}`,
            )
            .join("\n")
        : "(none forged yet)";

    const routingDirective =
      explicit === "builder"
        ? `Explicit target: builder. Stay in builder mode (do not delegate to spoon_runner unless asked) and prefix your reply with "[builder] ".`
        : explicit && spoons.some((s) => s.slug === explicit)
          ? `Explicit target: forged agent "${explicit}". Call activate_spoon({ slug: "${explicit}" }), delegate directly to spoon_runner, and prefix your iMessage reply with "[${explicit}] ".`
          : `Auto-routing enabled. If the text is clearly for one of the forged agents below, call activate_spoon + spoon_runner and prefix your reply with "[<slug>] ". If the user wants to create/edit/manage agents, handle it as builder and prefix with "[builder] ". If two agents could equally apply, ask a 1-line clarifying question.`;

    return {
      auth,
      context: [
        `Inbound Photon iMessage from ${message.author.fullName || message.author.userName}. Keep replies tight for iMessage. Approvals can be answered with 👍 (like) or 👎 (dislike) tapbacks.`,
        `Available forged agents:\n${rosterSummary}`,
        routingDirective,
      ],
    };
  },
  onTapback(_ctx, tapback) {
    if (!tapback.added) return null;
    if (
      !isAllowedSender([
        tapback.author.userId,
        tapback.author.userName,
        tapback.author.fullName,
      ])
    ) {
      return null;
    }
    const auth = defaultPhotonAuth(tapback);
    if (tapback.tapback === "like") return { auth, answer: "approve" };
    if (tapback.tapback === "dislike") return { auth, answer: "deny" };
    return { auth };
  },
});
