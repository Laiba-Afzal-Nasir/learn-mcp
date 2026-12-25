import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { handler } from "../src/index.ts";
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

const resourceSchema = z.object({
	uri: z.string(),
	name: z.string(),
	title: z.string().optional(),
	description: z.string().optional(),
	mimeType: z.string().optional(),
});

const listResourcesResultSchema = z.object({
	resources: z.array(resourceSchema),
});

const listResourceTemplatesResultSchema = z.object({
	resourceTemplates: z.array(
		z.object({
			uriTemplate: z.string(),
			name: z.string(),
			title: z.string().optional(),
			description: z.string().optional(),
			mimeType: z.string().optional(),
		}),
	),
});

const readResourceResultSchema = z.object({
	contents: z.array(
		z.object({
			uri: z.string(),
			mimeType: z.string().optional(),
			text: z.string().optional(),
		}),
	),
});

const promptArgumentSchema = z.object({
	name: z.string(),
	description: z.string().optional(),
	required: z.boolean().optional(),
});

const listPromptsResultSchema = z.object({
	prompts: z.array(
		z.object({
			name: z.string(),
			title: z.string().optional(),
			description: z.string().optional(),
			arguments: z.array(promptArgumentSchema).optional(),
		}),
	),
});

const getPromptResultSchema = z.object({
	description: z.string().optional(),
	messages: z.array(
		z.object({
			role: z.string(),
			content: z.object({
				type: z.string(),
				text: z.string().optional(),
			}),
		}),
	),
});

const notificationSchema = z.object({
	jsonrpc: z.literal("2.0"),
	method: z.string(),
	params: z
		.object({
			notifications: z.record(z.string(), z.unknown()).optional(),
			_meta: z.record(z.string(), z.unknown()).optional(),
		})
		.optional(),
});

type ToolArgs = {
	title?: string;
	body?: string;
	id?: string;
	limit?: number;
	cursor?: string;
};
type ToolCallParams = { name: string; arguments: ToolArgs };
type ReadResourceParams = { uri: string };
type PromptArgs = { tag?: string };
type PromptGetParams = { name: string; arguments?: PromptArgs };
type RpcEnvelope = z.infer<typeof envelopeSchema>;

const ENDPOINT = "https://learn-mcp-step-03.example.workers.dev/mcp";
const HOST = "learn-mcp-step-03.example.workers.dev";
const NOTE_PREFIX = "note:";
// JSON-RPC Invalid params: the error for a missing resource or a bad prompt request.
const INVALID_PARAMS = -32_602;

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

const ENVELOPE_META = {
	"io.modelcontextprotocol/protocolVersion": "2026-07-28",
	"io.modelcontextprotocol/clientInfo": { name: "step-03-test", version: "1.0.0" },
	"io.modelcontextprotocol/clientCapabilities": {},
};

function mcpHeaders(method: string, name?: string): Record<string, string> {
	const headers: Record<string, string> = {
		Host: HOST,
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": "2026-07-28",
		"Mcp-Method": method,
	};
	if (name !== undefined) {
		headers["Mcp-Name"] = name;
	}
	return headers;
}

async function postMcp(
	method:
		| "tools/list"
		| "tools/call"
		| "resources/list"
		| "resources/templates/list"
		| "resources/read"
		| "prompts/list"
		| "prompts/get",
	params: ToolCallParams | ReadResourceParams | PromptGetParams | undefined,
	id: number,
): Promise<RpcEnvelope> {
	const name =
		(method === "tools/call" || method === "prompts/get") && params && "name" in params
			? params.name
			: method === "resources/read" && params && "uri" in params
				? params.uri
				: undefined;

	const response = await exports.default.fetch(ENDPOINT, {
		method: "POST",
		headers: mcpHeaders(method, name),
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			params: {
				...params,
				_meta: ENVELOPE_META,
			},
		}),
	});

	const body = await response.text();
	expect(response.status, body).toBe(200);
	return extractRpcEnvelope(body, response.headers.get("content-type") ?? "");
}

type SubscriptionStream = {
	nextEvent: (timeoutMs?: number) => Promise<z.infer<typeof notificationSchema>>;
	close: () => Promise<void>;
};

// Opens a subscriptions/listen stream and returns a reader for its SSE events.
// Calls the handler directly rather than through the Worker entrypoint, because the Workers
// runtime only lets the context that created a streaming response read its body.
type SubscriptionFilter = {
	resourcesListChanged?: boolean;
};

async function openSubscription(filter: SubscriptionFilter, id = 1): Promise<SubscriptionStream> {
	const response = await handler.fetch(
		new Request(ENDPOINT, {
			method: "POST",
			headers: mcpHeaders("subscriptions/listen"),
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method: "subscriptions/listen",
				params: { notifications: filter, _meta: ENVELOPE_META },
			}),
		}),
	);
	if (response.status !== 200 || response.body === null) {
		throw new Error(
			`subscriptions/listen failed with ${response.status}: ${await response.text()}`,
		);
	}
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";

	async function nextEvent(timeoutMs = 2000): Promise<z.infer<typeof notificationSchema>> {
		for (;;) {
			const frameEnd = buffer.indexOf("\n\n");
			if (frameEnd !== -1) {
				const frame = buffer.slice(0, frameEnd);
				buffer = buffer.slice(frameEnd + 2);
				const data = frame
					.split("\n")
					.filter((line) => line.startsWith("data:"))
					.map((line) => line.slice("data:".length).trim())
					.join("\n");
				if (data.length > 0) {
					return notificationSchema.parse(JSON.parse(data));
				}
				continue; // A keepalive comment, not an event.
			}
			let timer: ReturnType<typeof setTimeout> | undefined;
			const timeout = new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`Timed out waiting for an event after ${timeoutMs}ms`)),
					timeoutMs,
				);
			});
			let read: ReadableStreamReadResult<Uint8Array>;
			try {
				read = await Promise.race([reader.read(), timeout]);
			} finally {
				if (timer !== undefined) {
					clearTimeout(timer);
				}
			}
			if (read.done) {
				throw new Error("Subscription stream ended");
			}
			buffer += decoder.decode(read.value, { stream: true });
		}
	}

	return {
		nextEvent,
		async close() {
			await reader.cancel().catch(() => {});
		},
	};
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

async function listResources(id = 1) {
	const envelope = await postMcp("resources/list", undefined, id);
	expect(envelope.error).toBeUndefined();
	if (envelope.result === undefined) {
		throw new Error("resources/list returned no result");
	}
	return listResourcesResultSchema.parse(envelope.result);
}

async function readResource(uri: string, id = 1): Promise<RpcEnvelope> {
	return postMcp("resources/read", { uri }, id);
}

async function listPrompts(id = 1) {
	const envelope = await postMcp("prompts/list", undefined, id);
	expect(envelope.error).toBeUndefined();
	if (envelope.result === undefined) {
		throw new Error("prompts/list returned no result");
	}
	return listPromptsResultSchema.parse(envelope.result);
}

async function getPrompt(args: PromptArgs | undefined, id = 1): Promise<RpcEnvelope> {
	return postMcp(
		"prompts/get",
		args === undefined ? { name: "summarize_notes" } : { name: "summarize_notes", arguments: args },
		id,
	);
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

	it("lists each note as a note:// resource and advertises the note://{id} template", async () => {
		const first = await createNote("First note", "First body", 1);
		const second = await createNote("Second note", "Second body", 2);
		// A malformed record must not break the list; it is skipped like list_notes skips it.
		await env.NOTES.put(`${NOTE_PREFIX}not-a-uuid`, "garbage");

		const listed = await listResources(3);
		expect(listed.resources.map((resource) => resource.uri).sort()).toEqual(
			[`note://${first.id}`, `note://${second.id}`].sort(),
		);
		const firstResource = listed.resources.find(
			(resource) => resource.uri === `note://${first.id}`,
		);
		expect(firstResource).toEqual({
			uri: `note://${first.id}`,
			name: "First note",
			title: "First note",
			description: `Note created ${first.createdAt}.`,
			mimeType: "text/plain",
		});

		const templatesEnvelope = await postMcp("resources/templates/list", undefined, 4);
		expect(templatesEnvelope.error).toBeUndefined();
		const templates = listResourceTemplatesResultSchema.parse(templatesEnvelope.result);
		expect(templates.resourceTemplates).toEqual([
			{
				uriTemplate: "note://{id}",
				name: "note",
				title: "Note",
				description: "A saved note, exposed as a resource the user can attach to the conversation.",
				mimeType: "text/plain",
			},
		]);
	});

	it("reads a note resource as text and returns -32602 for missing or invalid notes", async () => {
		const note = await createNote("Attach me", "The full note text.", 1);

		const read = await readResource(`note://${note.id}`, 2);
		expect(read.error).toBeUndefined();
		expect(readResourceResultSchema.parse(read.result)).toEqual({
			contents: [
				{
					uri: `note://${note.id}`,
					mimeType: "text/plain",
					text: "The full note text.",
				},
			],
		});

		// UUIDs are case-insensitive, so an uppercase id must resolve to the same note.
		const upperUri = `note://${note.id.toUpperCase()}`;
		const upperRead = await readResource(upperUri, 3);
		expect(upperRead.error).toBeUndefined();
		expect(readResourceResultSchema.parse(upperRead.result).contents[0]?.text).toBe(
			"The full note text.",
		);

		const missing = await readResource(`note://${crypto.randomUUID()}`, 4);
		expect(rpcErrorSchema.parse(missing.error)).toMatchObject({ code: INVALID_PARAMS });
		expect(rpcErrorSchema.parse(missing.error).message).toContain("Resource not found");

		const invalid = await readResource("note://not-a-uuid", 5);
		expect(rpcErrorSchema.parse(invalid.error)).toMatchObject({ code: INVALID_PARAMS });

		const unknownScheme = await readResource("https://example.com/notes/1", 6);
		expect(rpcErrorSchema.parse(unknownScheme.error)).toMatchObject({ code: INVALID_PARAMS });

		const deleted = await callTool("delete_note", { id: note.id }, deleteResultSchema, 7);
		expect(deleted.isError).toBeFalsy();
		const afterDelete = await readResource(`note://${note.id}`, 8);
		expect(rpcErrorSchema.parse(afterDelete.error)).toMatchObject({ code: INVALID_PARAMS });
		expect((await listResources(9)).resources).toEqual([]);
	});

	it("sends resources/list_changed on subscriptions/listen when a note is created or deleted", async () => {
		const stream = await openSubscription({ resourcesListChanged: true }, 1);
		try {
			const acknowledged = await stream.nextEvent();
			expect(acknowledged).toEqual({
				jsonrpc: "2.0",
				method: "notifications/subscriptions/acknowledged",
				params: {
					notifications: { resourcesListChanged: true },
					_meta: { "io.modelcontextprotocol/subscriptionId": 1 },
				},
			});

			const created = await createNote("Notify me", "Created while listening", 2);
			expect(await stream.nextEvent()).toEqual({
				jsonrpc: "2.0",
				method: "notifications/resources/list_changed",
				params: { _meta: { "io.modelcontextprotocol/subscriptionId": 1 } },
			});

			const deleted = await callTool("delete_note", { id: created.id }, deleteResultSchema, 3);
			expect(deleted.isError).toBeFalsy();
			expect(await stream.nextEvent()).toEqual({
				jsonrpc: "2.0",
				method: "notifications/resources/list_changed",
				params: { _meta: { "io.modelcontextprotocol/subscriptionId": 1 } },
			});

			// Deleting a note that does not exist changes nothing, so nothing is announced.
			const missing = await callTool(
				"delete_note",
				{ id: crypto.randomUUID() },
				errorResultSchema,
				4,
			);
			expect(missing.isError).toBe(true);
			await expect(stream.nextEvent(200)).rejects.toThrow("Timed out waiting for an event");
		} finally {
			await stream.close();
		}
	});

	it("lists the summarize_notes prompt with an optional tag argument", async () => {
		const listed = await listPrompts(1);
		expect(listed.prompts).toEqual([
			{
				name: "summarize_notes",
				title: "Summarize notes",
				description: expect.stringContaining("summarize saved notes"),
				arguments: [
					{
						name: "tag",
						description: "Optional tag or topic to narrow the summary, for example pricing.",
						required: false,
					},
				],
			},
		]);
	});

	it("builds summarize_notes messages that point the model at the notes tools and resources", async () => {
		const all = await getPrompt(undefined, 1);
		expect(all.error).toBeUndefined();
		const allResult = getPromptResultSchema.parse(all.result);
		expect(allResult.description).toBe("Summarize saved notes.");
		expect(allResult.messages).toHaveLength(1);
		expect(allResult.messages[0]?.role).toBe("user");
		expect(allResult.messages[0]?.content.type).toBe("text");
		const allText = allResult.messages[0]?.content.text ?? "";
		expect(allText).toContain("Summarize my saved notes.");
		expect(allText).toContain("list_notes");
		expect(allText).toContain("get_note");
		expect(allText).toContain("note://");
		expect(allText).not.toContain("about the tag");

		// The tag is trimmed before it reaches the message.
		const tagged = await getPrompt({ tag: "  pricing  " }, 2);
		expect(tagged.error).toBeUndefined();
		const taggedResult = getPromptResultSchema.parse(tagged.result);
		expect(taggedResult.description).toBe('Summarize saved notes about "pricing".');
		expect(taggedResult.messages).toHaveLength(1);
		const taggedText = taggedResult.messages[0]?.content.text ?? "";
		expect(taggedText).toContain('about the tag "pricing"');
		expect(taggedText).toContain("list_notes");
		expect(taggedText).toContain("get_note");
		expect(taggedText).toContain("note://");
	});

	it("rejects invalid prompt arguments and unknown prompts with -32602", async () => {
		const blank = await getPrompt({ tag: "   " }, 1);
		expect(rpcErrorSchema.parse(blank.error)).toMatchObject({ code: INVALID_PARAMS });
		expect(rpcErrorSchema.parse(blank.error).message).toContain(
			"Invalid arguments for prompt summarize_notes",
		);

		const tooLong = await getPrompt({ tag: "x".repeat(101) }, 2);
		expect(rpcErrorSchema.parse(tooLong.error)).toMatchObject({ code: INVALID_PARAMS });

		const unknown = await postMcp("prompts/get", { name: "does_not_exist" }, 3);
		expect(rpcErrorSchema.parse(unknown.error)).toMatchObject({ code: INVALID_PARAMS });
		expect(rpcErrorSchema.parse(unknown.error).message).toContain("not found");
	});
});
