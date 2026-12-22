import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { listNotesInputSchema } from "../src/server.ts";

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

const annotationsSchema = z.object({
	readOnlyHint: z.boolean().optional(),
	destructiveHint: z.boolean().optional(),
	idempotentHint: z.boolean().optional(),
	openWorldHint: z.boolean().optional(),
});

const toolListResponseSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.number(),
	result: z
		.object({
			tools: z.array(
				z.object({
					name: z.string(),
					description: z.string().optional(),
					annotations: annotationsSchema.optional(),
				}),
			),
		})
		.optional(),
	error: rpcErrorSchema.optional(),
});

const noteSummarySchema = z.object({
	id: z.uuid(),
	title: z.string(),
	createdAt: z.iso.datetime(),
});

const noteSchema = noteSummarySchema.extend({
	body: z.string(),
});

const noteResultSchema = z.object({
	content: z.array(textContentSchema).optional(),
	structuredContent: noteSchema.optional(),
	isError: z.boolean().optional(),
});

const listResultSchema = z.object({
	content: z.array(textContentSchema).optional(),
	structuredContent: z
		.object({
			notes: z.array(noteSummarySchema),
			nextCursor: z.string().nullable(),
		})
		.optional(),
	isError: z.boolean().optional(),
});

const deleteResultSchema = z.object({
	content: z.array(textContentSchema).optional(),
	structuredContent: z
		.object({
			id: z.uuid(),
			title: z.string().nullable(),
			deleted: z.boolean(),
		})
		.optional(),
	isError: z.boolean().optional(),
});

const errorResultSchema = z.object({
	content: z.array(textContentSchema).optional(),
	structuredContent: z.unknown().optional(),
	isError: z.boolean().optional(),
});

type ToolArgs = {
	title?: string;
	body?: string;
	id?: string;
	limit?: number;
	cursor?: string;
};
type ToolCallParams = { name: string; arguments: ToolArgs };
type RpcEnvelope = z.infer<typeof envelopeSchema>;

const ENDPOINT = "https://learn-mcp-step-02.example.workers.dev/mcp";
const HOST = "learn-mcp-step-02.example.workers.dev";
const NOTE_PREFIX = "note:";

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
					"io.modelcontextprotocol/clientInfo": { name: "step-02-test", version: "1.0.0" },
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

async function expectRejected(
	name: string,
	args: ToolArgs,
	id: number,
	field: keyof ToolArgs,
): Promise<void> {
	const envelope = await postMcp("tools/call", { name, arguments: args }, id);
	expect(envelope.error).toBeUndefined();
	if (envelope.result === undefined) {
		throw new Error(`Tool ${name} returned no result`);
	}
	const result = errorResultSchema.parse(envelope.result);
	expect(result.isError).toBe(true);
	const text = (result.content ?? []).map((item) => item.text ?? "").join("\n");
	expect(text).toContain("Input validation error");
	expect(text).toContain(`Invalid arguments for tool ${name}`);
	expect(text).toContain(field);
}

async function createNote(title: string, body: string, id = 1) {
	const result = await callTool("create_note", { title, body }, noteResultSchema, id);
	expect(result.isError).toBeFalsy();
	if (!result.structuredContent) {
		throw new Error("create_note returned no structured content");
	}
	return result.structuredContent;
}

beforeEach(async () => {
	let cursor: string | undefined;
	for (;;) {
		const page = await env.NOTES.list({ prefix: NOTE_PREFIX, cursor });
		await Promise.all(page.keys.map((key) => env.NOTES.delete(key.name)));
		if (page.list_complete) {
			break;
		}
		cursor = page.cursor;
	}
});

describe("Notes MCP server", () => {
	it("lists the four notes tools with descriptions and annotations", async () => {
		const response = toolListResponseSchema.parse(await postMcp("tools/list", undefined, 1));
		expect(response.error).toBeUndefined();
		const tools = response.result?.tools ?? [];
		expect(tools.map((tool) => tool.name)).toEqual([
			"list_notes",
			"get_note",
			"create_note",
			"delete_note",
		]);

		const byName = new Map(tools.map((tool) => [tool.name, tool]));
		expect(byName.get("list_notes")?.description).toContain("find a note's ID");
		expect(byName.get("get_note")?.description).toContain("full title and body");
		expect(byName.get("create_note")?.description).toContain("Create and save a new note");
		expect(byName.get("delete_note")?.description).toContain("Permanently delete");

		expect(byName.get("list_notes")?.annotations).toMatchObject({
			readOnlyHint: true,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false,
		});
		expect(byName.get("get_note")?.annotations).toMatchObject({
			readOnlyHint: true,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false,
		});
		expect(byName.get("create_note")?.annotations).toMatchObject({
			readOnlyHint: false,
			destructiveHint: false,
			idempotentHint: false,
			openWorldHint: false,
		});
		expect(byName.get("delete_note")?.annotations).toMatchObject({
			readOnlyHint: false,
			destructiveHint: true,
			idempotentHint: true,
			openWorldHint: false,
		});
	});

	it("creates a note in KV and reads it back on a later request", async () => {
		const created = await callTool(
			"create_note",
			{ title: "  Call Ali  ", body: "  Wants a price list on Friday.  " },
			noteResultSchema,
		);

		expect(created.isError).toBeFalsy();
		const note = created.structuredContent;
		if (!note) {
			throw new Error("create_note returned no note");
		}
		expect(note.title).toBe("Call Ali");
		expect(note.body).toBe("Wants a price list on Friday.");
		expect(note.id).toMatch(/^[0-9a-f-]{36}$/);
		expect(created.content?.[0]?.text).toContain(note.id);

		const stored = await env.NOTES.get(`${NOTE_PREFIX}${note.id}`, { type: "json" });
		expect(stored).toEqual(note);

		const fetched = await callTool("get_note", { id: note.id }, noteResultSchema, 2);
		expect(fetched.isError).toBeFalsy();
		expect(fetched.structuredContent).toEqual(note);
		expect(fetched.content?.[0]?.text).toContain(note.body);
	});

	it("lists summaries without bodies and follows the cursor to the next page", async () => {
		const first = await createNote("First note", "First body", 1);
		const second = await createNote("Second note", "Second body", 2);
		const third = await createNote("Third note", "Third body", 3);

		const pageOneResult = await callTool("list_notes", { limit: 2 }, listResultSchema, 10);
		expect(pageOneResult.isError).toBeFalsy();
		const pageOne = pageOneResult.structuredContent;
		if (!pageOne) {
			throw new Error("list_notes returned no page");
		}
		expect(pageOne.notes).toHaveLength(2);
		expect(pageOne.nextCursor).toEqual(expect.any(String));
		for (const summary of pageOne.notes) {
			expect(Object.keys(summary).sort()).toEqual(["createdAt", "id", "title"]);
			expect(summary).not.toHaveProperty("body");
		}
		expect(pageOneResult.content?.[0]?.text).toContain(pageOne.notes[0]?.id ?? "");

		const pageTwoResult = await callTool(
			"list_notes",
			{ limit: 2, cursor: pageOne.nextCursor ?? undefined },
			listResultSchema,
			11,
		);
		expect(pageTwoResult.isError).toBeFalsy();
		const pageTwo = pageTwoResult.structuredContent;
		if (!pageTwo) {
			throw new Error("list_notes returned no second page");
		}
		expect(pageTwo.notes).toHaveLength(1);
		expect(pageTwo.nextCursor).toBeNull();

		const listedIds = [...pageOne.notes, ...pageTwo.notes].map((note) => note.id).sort();
		expect(listedIds).toEqual([first.id, second.id, third.id].sort());
	});

	it("deletes a note and returns a recoverable error for a missing note", async () => {
		const note = await createNote("Delete me", "No longer needed", 1);

		const deleted = await callTool("delete_note", { id: note.id }, deleteResultSchema, 2);
		expect(deleted.isError).toBeFalsy();
		expect(deleted.structuredContent).toEqual({
			id: note.id,
			title: note.title,
			deleted: true,
		});
		expect(deleted.content?.[0]?.text).toContain(note.id);
		expect(await env.NOTES.get(`${NOTE_PREFIX}${note.id}`)).toBeNull();

		const missingGet = await callTool("get_note", { id: note.id }, errorResultSchema, 3);
		expect(missingGet.isError).toBe(true);
		expect(missingGet.content?.[0]?.text).toContain("was not found");
		expect(missingGet.content?.[0]?.text).toContain("list_notes");

		const missingDelete = await callTool("delete_note", { id: note.id }, errorResultSchema, 4);
		expect(missingDelete.isError).toBe(true);
		expect(missingDelete.content?.[0]?.text).toContain("was not found");
		expect(missingDelete.content?.[0]?.text).toContain("list_notes");
	});

	it("rejects invalid input before storing anything", async () => {
		await expectRejected("create_note", { title: "   ", body: "Body" }, 1, "title");
		await expectRejected("create_note", { title: "Title", body: "x".repeat(10_001) }, 2, "body");
		await expectRejected("get_note", { id: "not-a-uuid" }, 3, "id");
		await expectRejected("delete_note", { id: "not-a-uuid" }, 4, "id");
		await expectRejected("list_notes", { limit: 0 }, 5, "limit");
		await expectRejected("list_notes", { limit: 51 }, 6, "limit");
		await expectRejected("list_notes", { cursor: "   " }, 7, "cursor");

		const stored = await env.NOTES.list({ prefix: NOTE_PREFIX });
		expect(stored.keys).toHaveLength(0);
	});

	it("normalizes uppercase UUIDs for get_note and delete_note", async () => {
		const note = await createNote("Case test", "UUIDs are case-insensitive.", 1);
		const upperId = note.id.toUpperCase();

		const fetched = await callTool("get_note", { id: upperId }, noteResultSchema, 2);
		expect(fetched.isError).toBeFalsy();
		expect(fetched.structuredContent).toEqual(note);

		const deleted = await callTool("delete_note", { id: upperId }, deleteResultSchema, 3);
		expect(deleted.isError).toBeFalsy();
		expect(deleted.structuredContent).toEqual({
			id: note.id,
			title: note.title,
			deleted: true,
		});
		expect(await env.NOTES.get(`${NOTE_PREFIX}${note.id}`)).toBeNull();
	});

	it("preserves opaque list cursors exactly and rejects blank cursors", () => {
		const parsed = listNotesInputSchema.parse({ cursor: "  opaque-cursor  " });
		expect(parsed.cursor).toBe("  opaque-cursor  ");
		expect(parsed.limit).toBe(20);
		expect(listNotesInputSchema.safeParse({ cursor: "" }).success).toBe(false);
		expect(listNotesInputSchema.safeParse({ cursor: "   " }).success).toBe(false);
	});

	it("handles corrupted stored note data consistently", async () => {
		const id = crypto.randomUUID();
		const key = `${NOTE_PREFIX}${id}`;
		await env.NOTES.put(key, JSON.stringify({ id, title: "Broken" }));

		const read = await callTool("get_note", { id }, errorResultSchema, 1);
		expect(read.isError).toBe(true);
		expect(read.content?.[0]?.text).toContain("unreadable format");

		const deleted = await callTool("delete_note", { id }, deleteResultSchema, 2);
		expect(deleted.isError).toBeFalsy();
		expect(deleted.structuredContent).toEqual({ id, title: null, deleted: true });
		expect(deleted.content?.[0]?.text).toContain("unreadable");
		expect(await env.NOTES.get(key)).toBeNull();

		const afterDelete = await callTool("get_note", { id }, errorResultSchema, 3);
		expect(afterDelete.isError).toBe(true);
		expect(afterDelete.content?.[0]?.text).toContain("was not found");
	});

	it("handles malformed JSON stored note data consistently", async () => {
		const id = crypto.randomUUID();
		const key = `${NOTE_PREFIX}${id}`;
		await env.NOTES.put(key, "{not valid json");

		const read = await callTool("get_note", { id }, errorResultSchema, 1);
		expect(read.isError).toBe(true);
		expect(read.content?.[0]?.text).toContain("unreadable format");

		const deleted = await callTool("delete_note", { id }, deleteResultSchema, 2);
		expect(deleted.isError).toBeFalsy();
		expect(deleted.structuredContent).toEqual({ id, title: null, deleted: true });
		expect(deleted.content?.[0]?.text).toContain("unreadable");
		expect(await env.NOTES.get(key)).toBeNull();

		const retry = await callTool("delete_note", { id }, errorResultSchema, 3);
		expect(retry.isError).toBe(true);
		expect(retry.content?.[0]?.text).toContain("was not found");
		expect(retry.content?.[0]?.text).toContain("list_notes");
	});

	it("returns a recoverable error when retrying delete_note", async () => {
		const note = await createNote("Retry delete", "Body", 1);

		const first = await callTool("delete_note", { id: note.id }, deleteResultSchema, 2);
		expect(first.isError).toBeFalsy();
		expect(first.structuredContent).toEqual({
			id: note.id,
			title: note.title,
			deleted: true,
		});

		const second = await callTool("delete_note", { id: note.id }, errorResultSchema, 3);
		expect(second.isError).toBe(true);
		expect(second.content?.[0]?.text).toContain("was not found");
		expect(second.content?.[0]?.text).toContain("list_notes");
		expect(await env.NOTES.get(`${NOTE_PREFIX}${note.id}`)).toBeNull();
	});
});
