import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately bad example for comparison only; never register this on the live server.
export function registerBadSaveTool(server: McpServer): void {
	server.registerTool(
		"save",
		{
			// No description on purpose, to show how little guidance the model receives.
			inputSchema: z.object({
				data: z.unknown().optional(),
			}),
		},
		async () => ({
			content: [{ type: "text", text: "Saved." }],
		}),
	);
}
