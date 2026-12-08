import { otel } from "eve/instrumentation/otel";

/**
 * Configure OpenTelemetry & Vercel Agent Runs trace capture so single-tenant
 * deployments record full span inputs/outputs for iMessage, Schedule, and TUI runs.
 */
export default otel({
  resource: {
    "deployment.environment": process.env.VERCEL_ENV ?? "development",
    "service.name": "forging-spoons",
  },
  tracePolicy: () => ({
    emit: true,
    recordInputs: true,
    recordOutputs: true,
  }),
});
