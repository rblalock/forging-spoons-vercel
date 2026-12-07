import { defineDynamic, defineSkill } from "eve/skills";
import { getActiveSpoon } from "../../../lib/spoons";

/**
 * Dynamically mounts every procedural skill authored for the active forged Spoon.
 */
export default defineDynamic(async (ctx) => {
  const skills = await ctx.memo("active-spoon-skills", async () => {
    const active = await getActiveSpoon();
    return active?.blueprint.skills ?? [];
  });

  if (skills.length === 0) return null;

  const map: Record<string, ReturnType<typeof defineSkill>> = {};
  for (const skill of skills) {
    map[skill.name] = defineSkill({
      description: skill.description,
      content: skill.body,
    });
  }
  return map;
});
