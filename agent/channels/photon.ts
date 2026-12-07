import { connectPhotonCredentials } from "@vercel/connect/eve";
import { defaultPhotonAuth, photonIMessageChannel } from "eve/channels/photon";

/**
 * Photon iMessage channel for Forging Spoons.
 *
 * Works two ways out of the box:
 * 1. Vercel Connect: set PHOTON_CONNECT_ID (e.g. "photon/forging-spoons") or run
 *    `npx eve add channel/photon-imessage`.
 * 2. Portable credentials: set IMESSAGE_PROJECT_ID, IMESSAGE_PROJECT_SECRET,
 *    and IMESSAGE_WEBHOOK_SECRET in `.env.local` / Vercel env vars.
 *
 * Credentials resolve lazily on first webhook/message, so local `eve dev` and the
 * Forging Spoons TUI start cleanly even before Photon is configured.
 */
const connectId = process.env.PHOTON_CONNECT_ID?.trim();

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
  onMessage(_ctx, message) {
    if (message.author.isBot) return null;
    const auth = defaultPhotonAuth(message);
    return {
      auth,
      context: [
        `Inbound Photon iMessage from ${message.author.fullName || message.author.userName}. Keep replies concise for iMessage; approvals can be answered with 👍 (like) or 👎 (dislike) tapbacks.`,
      ],
    };
  },
  onTapback(_ctx, tapback) {
    if (!tapback.added) return null;
    const auth = defaultPhotonAuth(tapback);
    if (tapback.tapback === "like") return { auth, answer: "approve" };
    if (tapback.tapback === "dislike") return { auth, answer: "deny" };
    return { auth };
  },
});
