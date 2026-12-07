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
 * Optional sender guard: set PHOTON_ALLOWED_SENDERS as a comma-separated list of
 * phone numbers or emails (e.g. "+15551234567,me@icloud.com") so only authorized
 * senders can trigger turns on your deployment.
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
    return {
      auth,
      context: [
        `Inbound Photon iMessage from ${message.author.fullName || message.author.userName}. Keep replies concise for iMessage; approvals can be answered with 👍 (like) or 👎 (dislike) tapbacks.`,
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
