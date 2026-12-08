import { defineAgent } from "eve";

export default defineAgent({
  description:
    "Executes a peer forged Spoon during a Spoon-to-Spoon handoff with its own instructions and sandbox tools.",
  model: "openai/gpt-6-luna-fast",
  reasoning: "medium",
  tool: false,
});
