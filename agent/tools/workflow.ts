import { workflow } from "eve/tools/workflow";

// Code Mode: lets the Blacksmith compose forging, verification, and subagent runs in one turn.
export default workflow({ mode: "execute", tools: true });
