import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// The handler holds no request data, so one module-level instance can serve every request.
const handler = createMcpHandler(() => createServer(env), { route: "/mcp" });

export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
