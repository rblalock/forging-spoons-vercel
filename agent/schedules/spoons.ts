import { byPrincipal, defineDynamicSchedules } from "eve/schedules";
import { z } from "zod";
import eve from "../channels/eve";
import photon from "../channels/photon";

/**
 * Runtime Vercel Dynamic Schedules for forged Spoons.
 *
 * When a user asks to schedule a forged Spoon (e.g. "every morning at 8am Eastern"
 * or "check every 30 min and only text me if something changed"), the builder arms
 * a live schedule here — zero redeploy required. On Vercel, occurrences are stored
 * and fired by Vercel Schedules + Queues and routed straight back to the creator's
 * Photon iMessage thread (or eve channel).
 */
export default defineDynamicSchedules({
  id: "spoons",
  description:
    "Create, list, pause, invoke, or delete live recurring/one-time Vercel schedules for forged Spoons without redeploying. Supports quietIfNothingNew for silent monitors.",
  inputSchema: z
    .object({
      slug: z.string().min(2).max(64).describe("Slug of the forged Spoon to run."),
      task: z
        .string()
        .min(3)
        .max(1500)
        .describe("Prompt/task the forged Spoon should execute when this schedule fires."),
      quietIfNothingNew: z
        .boolean()
        .default(false)
        .describe(
          "When true, stay silent via no_reply if nothing new or actionable is found (ideal for polling monitors).",
        ),
    })
    .strict(),
  scope: byPrincipal,
  preparePayload(input, context) {
    const channelKind = context.channel?.kind ?? "eve";
    const continuationToken = context.channel?.continuationToken ?? null;
    return {
      slug: input.slug,
      task: input.task,
      quietIfNothingNew: input.quietIfNothingNew ?? false,
      deliveryChannel: channelKind === "channel:photon" && continuationToken ? "photon" : "eve",
      deliveryTarget: continuationToken,
    };
  },
  async auth() {
    return { attributes: {} };
  },
  async run({ payload, occurrence, to }) {
    const quietClause = payload.quietIfNothingNew
      ? `3. If "${payload.slug}" reports nothing new or actionable (or empty reply), call no_reply so no unnecessary message is sent.`
      : `3. Reply concisely with "[${payload.slug}] " followed by the live result.`;

    const prompt = [
      `Scheduled run for forged Spoon "${payload.slug}" (${occurrence.displayName}, scheduled ${occurrence.scheduledAt}).`,
      `1. Call call_spoon({ slug: "${payload.slug}", message: ${JSON.stringify(payload.task)} }).`,
      `2. Review the reply.`,
      quietClause,
    ].join("\n");

    if (payload.deliveryChannel === "photon" && payload.deliveryTarget) {
      await to(photon, { threadId: payload.deliveryTarget }).send(prompt, {
        idempotencyKey: `${occurrence.executionId}:${payload.slug}`,
      });
      return;
    }

    await to(eve, { schedule: payload.slug }).send(prompt, {
      idempotencyKey: `${occurrence.executionId}:${payload.slug}`,
    });
  },
});
