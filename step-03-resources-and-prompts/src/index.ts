import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// The handler holds no request data, so one module-level instance can serve every request.
// Its notify controls publish on the handler's own subscriptions/listen bus, so a note change
// is announced to clients holding an open listen stream on this same handler.
export const handler = createMcpHandler(
	() => createServer(env, { onNotesChanged: () => handler.notify.resourcesChanged() }),
	{ route: "/mcp" },
);

export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
