import { defineAgent } from "eve";

export default defineAgent({
  description:
    "Run and test-drive the currently active forged Spoon locally using its dynamic instructions, persona, and tool specs.",
  model: "openai/gpt-6-luna-fast",
  reasoning: "medium",
});
