import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		compatibilityDate: "2026-12-22",
		entrypoint,
		env: {
			// Each step uses its own namespace so earlier steps' notes stay isolated.
			NOTES: bindings.kv({ id: "b96b01f03d684403a97190b0310f9754" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
