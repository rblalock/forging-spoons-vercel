import { workflow } from "eve/tools/workflow";

/**
 * Code Mode for every forged Spoon: lets any dynamic agent compose its tools,
 * MCP/OpenAPI connections, and peer Spoon handoffs in one durable QuickJS-WASM
 * program with parallel execution, JS payload filtering, and batched approvals.
 */
export default workflow({
  mode: "execute",
  tools: true,
  maxSubagents: 8,
});
