// OpenTelemetry bootstrap. Imported first by server.ts so auto-instrumentation can patch modules.
// Tracing is off unless OTEL_EXPORTER_OTLP_ENDPOINT is set, so tests and local runs stay quiet.
import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

let sdk: NodeSDK | undefined;

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME ?? "travel-planner-api",
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      getNodeAutoInstrumentations({
        // Filesystem spans are noise for an API service.
        "@opentelemetry/instrumentation-fs": { enabled: false },
      }),
    ],
  });
  sdk.start();
  process.on("SIGTERM", () => void sdk?.shutdown());
}

export const tracingEnabled = () => sdk !== undefined;
