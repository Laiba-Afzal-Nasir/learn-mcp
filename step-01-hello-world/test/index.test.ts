import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

const textContentSchema = z.object({
	type: z.string(),
	text: z.string().optional(),
});

const rpcErrorSchema = z.object({
	code: z.number(),
	message: z.string(),
});

const envelopeSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.union([z.string(), z.number(), z.null()]).optional(),
	result: z.unknown().optional(),
	error: z.unknown().optional(),
});

const toolListResponseSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.number(),
	result: z
		.object({
			tools: z.array(z.object({ name: z.string(), description: z.string().optional() })),
		})
		.optional(),
	error: rpcErrorSchema.optional(),
});

const greetResultSchema = z.object({
	content: z.array(textContentSchema).optional(),
	structuredContent: z.object({ message: z.string() }).optional(),
	isError: z.boolean().optional(),
});

const timeResultSchema = z.object({
	content: z.array(textContentSchema).optional(),
	structuredContent: z
		.object({
			timezone: z.string(),
			iso: z.string(),
			formatted: z.string(),
		})
		.optional(),
	isError: z.boolean().optional(),
});

type ToolArgs = { name: string } | { timezone?: string };
type ToolCallParams = { name: string; arguments: ToolArgs };
type RpcEnvelope = z.infer<typeof envelopeSchema>;

const ENDPOINT = "https://learn-mcp-step-01.example.workers.dev/mcp";
const HOST = "learn-mcp-step-01.example.workers.dev";

function parseEnvelope(body: string): RpcEnvelope {
	const parsed: unknown = JSON.parse(body);
	return envelopeSchema.parse(parsed);
}

function extractRpcEnvelope(body: string, contentType: string): RpcEnvelope {
	const candidates = contentType.includes("text/event-stream")
		? body
				.split("\n")
				.filter((line) => line.startsWith("data:"))
				.map((line) => parseEnvelope(line.slice("data:".length).trim()))
		: [parseEnvelope(body)];

	const response = candidates.find(
		(message) =>
			message.id !== undefined &&
			message.id !== null &&
			(message.result !== undefined || message.error !== undefined),
	);
	if (!response) {
		throw new Error(`No JSON-RPC response found in body: ${body}`);
	}
	return response;
}

async function postMcp(
	method: "tools/list" | "tools/call",
	params: ToolCallParams | undefined,
	id: number,
): Promise<RpcEnvelope> {
	const headers: Record<string, string> = {
		Host: HOST,
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": "2026-07-28",
		"Mcp-Method": method,
	};
	if (params) {
		headers["Mcp-Name"] = params.name;
	}

	const response = await exports.default.fetch(ENDPOINT, {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientInfo": { name: "step-01-test", version: "1.0.0" },
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});

	const body = await response.text();
	expect(response.status, body).toBe(200);
	return extractRpcEnvelope(body, response.headers.get("content-type") ?? "");
}

async function callTool<T>(name: string, args: ToolArgs, schema: z.ZodType<T>, id = 1): Promise<T> {
	const envelope = envelopeSchema.parse(await postMcp("tools/call", { name, arguments: args }, id));
	expect(envelope.error).toBeUndefined();
	if (envelope.result === undefined) {
		throw new Error(`Tool ${name} returned no result`);
	}
	return schema.parse(envelope.result);
}

describe("MCP server", () => {
	it("lists the greet and get_time tools", async () => {
		const response = toolListResponseSchema.parse(await postMcp("tools/list", undefined, 1));
		expect(response.error).toBeUndefined();
		expect(response.result?.tools.map((tool) => tool.name)).toEqual(["greet", "get_time"]);
		expect(response.result?.tools[0]?.description).toContain("friendly greeting");
		expect(response.result?.tools[1]?.description).toContain("IANA time zone");
	});

	it("greets a named person", async () => {
		const result = await callTool("greet", { name: "Ayesha" }, greetResultSchema);
		expect(result.isError).toBeFalsy();
		expect(result.content?.[0]?.text).toBe("Hello, Ayesha! Welcome!");
		expect(result.structuredContent).toEqual({ message: "Hello, Ayesha! Welcome!" });
	});

	it("isolates 20 concurrent greet calls with different names", async () => {
		const names = Array.from({ length: 20 }, (_, index) => `Concurrent ${index + 1}`);
		const results = await Promise.all(
			names.map((name, index) => callTool("greet", { name }, greetResultSchema, 100 + index)),
		);

		results.forEach((result, index) => {
			const message = `Hello, ${names[index]}! Welcome!`;
			expect(result.isError).toBeFalsy();
			expect(result.content?.[0]?.text).toBe(message);
			expect(result.structuredContent).toEqual({ message });
		});
	});

	it("returns the current time in UTC by default and in a named zone", async () => {
		const before = Date.now();
		const utc = await callTool("get_time", {}, timeResultSchema);
		const after = Date.now();

		expect(utc.isError).toBeFalsy();
		expect(utc.structuredContent?.timezone).toBe("UTC");
		const utcTime = Date.parse(utc.structuredContent?.iso ?? "");
		expect(utcTime).toBeGreaterThanOrEqual(before - 1000);
		expect(utcTime).toBeLessThanOrEqual(after + 1000);
		expect(utc.content?.[0]?.text).toContain("The current time in UTC is");

		const karachi = await callTool("get_time", { timezone: "Asia/Karachi" }, timeResultSchema);
		expect(karachi.isError).toBeFalsy();
		expect(karachi.structuredContent?.timezone).toBe("Asia/Karachi");
		expect(karachi.content?.[0]?.text).toContain("The current time in Asia/Karachi is");
	});

	it("treats an empty or blank timezone as UTC", async () => {
		const empty = await callTool("get_time", { timezone: "" }, timeResultSchema);
		expect(empty.isError).toBeFalsy();
		expect(empty.structuredContent?.timezone).toBe("UTC");
		expect(empty.content?.[0]?.text).toContain("The current time in UTC is");

		const blank = await callTool("get_time", { timezone: "   " }, timeResultSchema);
		expect(blank.isError).toBeFalsy();
		expect(blank.structuredContent?.timezone).toBe("UTC");
		expect(blank.content?.[0]?.text).toContain("The current time in UTC is");
	});

	it("returns a recoverable error for an invalid time zone", async () => {
		const result = await callTool("get_time", { timezone: "Not/AZone" }, timeResultSchema);
		expect(result.isError).toBe(true);
		expect(result.content?.[0]?.text).toContain('Unknown time zone "Not/AZone"');
	});
});
