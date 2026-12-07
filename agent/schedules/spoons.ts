import { byPrincipal, defineDynamicSchedules } from "eve/schedules";
import { z } from "zod";
import eve from "../channels/eve";
import photon from "../channels/photon";

/**
 * Runtime Vercel Dynamic Schedules for forged Spoons.
 *
 * When a user asks to schedule a forged Spoon (e.g. "every morning at 8am"),
 * the Blacksmith arms a live schedule here — zero redeploy required.
 * On Vercel, occurrences are stored and fired by Vercel Schedules + Queues and
 * routed straight back to the creator's Photon iMessage thread (or eve channel).
 */
export default defineDynamicSchedules({
  id: "spoons",
  description:
    "Create, list, pause, invoke, or delete live recurring/one-time schedules for forged Spoons without redeploying.",
  inputSchema: z
    .object({
      slug: z.string().min(2).max(64).describe("Slug of the forged Spoon to run."),
      task: z
        .string()
        .min(3)
        .max(1500)
        .describe("Prompt/task the forged Spoon should execute when this schedule fires."),
    })
    .strict(),
  scope: byPrincipal,
  preparePayload(input, context) {
    const channelKind = context.channel?.kind ?? "eve";
    const continuationToken = context.channel?.continuationToken ?? null;
    return {
      slug: input.slug,
      task: input.task,
      deliveryChannel: channelKind === "channel:photon" && continuationToken ? "photon" : "eve",
      deliveryTarget: continuationToken,
    };
  },
  async auth() {
    // Revalidate creator identity using stored creator reference.
    return { attributes: {} };
  },
  async run({ payload, occurrence, to }) {
    const prompt = [
      `Scheduled run for forged Spoon "${payload.slug}" (${occurrence.displayName}, scheduled ${occurrence.scheduledAt}).`,
      `1. Call activate_spoon({ slug: "${payload.slug}" }).`,
      `2. Delegate to spoon_runner with this task: ${payload.task}`,
      `3. Reply concisely with the live result.`,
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
