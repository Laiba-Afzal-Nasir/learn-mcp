import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const greetInputSchema = z.object({
	name: z.string().trim().min(1).max(100).describe("The name of the person to greet."),
});

const greetOutputSchema = z.object({
	message: z.string().describe("The friendly greeting to show the user."),
});

const getTimeInputSchema = z.object({
	timezone: z
		.string()
		.trim()
		.max(100)
		.optional()
		.describe(
			"IANA time zone name, such as Asia/Karachi or America/New_York. Omit or leave blank to use UTC.",
		),
});

const getTimeOutputSchema = z.object({
	timezone: z.string().describe("The IANA time zone used for the result."),
	iso: z.string().describe("The current instant in UTC, in ISO 8601 format."),
	formatted: z
		.string()
		.describe("The current date and time in the time zone, ready to show the user."),
});

// Runs once per request: never move this instance, or request state, to module scope.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	server.registerTool(
		"greet",
		{
			title: "Greet a person",
			description:
				"Return a friendly greeting for a named person. Use when the user asks you to greet, welcome, or say hello to someone.",
			inputSchema: greetInputSchema,
			outputSchema: greetOutputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ name }) => {
			const message = `Hello, ${name}! Welcome!`;
			return {
				content: [{ type: "text", text: message }],
				structuredContent: { message },
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Return the current date and time in an IANA time zone, such as Asia/Karachi or America/New_York. Use when the user asks what time or date it is in a place; omit timezone to use UTC.",
			inputSchema: getTimeInputSchema,
			outputSchema: getTimeOutputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ timezone }) => {
			const requestedZone = timezone?.trim() || "UTC";
			const now = new Date();

			let formatter: Intl.DateTimeFormat;
			try {
				formatter = new Intl.DateTimeFormat("en-GB", {
					timeZone: requestedZone,
					dateStyle: "full",
					timeStyle: "long",
				});
			} catch {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown time zone "${requestedZone}". Use an IANA time zone name such as "Asia/Karachi" or "America/New_York", or omit timezone to use UTC.`,
						},
					],
				};
			}

			const resolvedZone = formatter.resolvedOptions().timeZone;
			const formatted = formatter.format(now);

			return {
				content: [{ type: "text", text: `The current time in ${resolvedZone} is ${formatted}.` }],
				structuredContent: {
					timezone: resolvedZone,
					iso: now.toISOString(),
					formatted,
				},
			};
		},
	);

	return server;
}
