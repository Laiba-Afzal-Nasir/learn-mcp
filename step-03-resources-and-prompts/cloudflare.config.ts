import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		compatibilityDate: "2026-12-25",
		entrypoint,
		env: {
			// Each step uses its own namespace so earlier steps' notes stay isolated.
			NOTES: bindings.kv({ id: "c05d5afab0d04bc69dc55f2d6261daf0" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
