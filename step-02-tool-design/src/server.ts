import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const NOTE_PREFIX = "note:";
const MAX_LIST_LIMIT = 50;
const DEFAULT_LIST_LIMIT = 20;

const noteIdSchema = z.uuid().describe("The note's UUID, returned by create_note or list_notes.");

const noteSummarySchema = z.object({
	id: noteIdSchema,
	title: z.string().describe("The note's title."),
	createdAt: z.iso.datetime().describe("When the note was created, in ISO 8601 format."),
});

const noteSchema = noteSummarySchema.extend({
	body: z.string().describe("The note's full text."),
});

const noteMetadataSchema = noteSummarySchema.omit({ id: true });

export const listNotesInputSchema = z.object({
	limit: z
		.number()
		.int()
		.min(1)
		.max(MAX_LIST_LIMIT)
		.default(DEFAULT_LIST_LIMIT)
		.describe("Maximum number of note summaries to return, from 1 to 50. Defaults to 20."),
	// A cursor is opaque, so validate it without transforming the value KV returned.
	cursor: z
		.string()
		.min(1)
		.max(1024)
		.refine((value) => value.trim().length > 0, "Cursor must not be blank.")
		.optional()
		.describe("Opaque cursor from a previous list_notes nextCursor. Omit it for the first page."),
});

const listNotesOutputSchema = z.object({
	notes: z.array(noteSummarySchema).describe("A page of note summaries, without note bodies."),
	nextCursor: z
		.string()
		.nullable()
		.describe("Pass this as cursor to get the next page, or null when there are no more notes."),
});

const noteIdInputSchema = z.object({
	id: noteIdSchema,
});

const createNoteInputSchema = z.object({
	title: z
		.string()
		.trim()
		.min(1)
		.max(200)
		.describe("A short note title, from 1 to 200 characters."),
	body: z
		.string()
		.trim()
		.min(1)
		.max(10_000)
		.describe("The note's text, from 1 to 10,000 characters."),
});

const deleteNoteOutputSchema = z.object({
	id: noteIdSchema,
	title: z
		.string()
		.nullable()
		.describe(
			"The deleted note's title, or null when no note existed or its stored content was unreadable.",
		),
	deleted: z
		.boolean()
		.describe("True if a stored note record was removed; false if no note with this ID existed."),
});

type Note = z.infer<typeof noteSchema>;
type NoteMetadata = z.infer<typeof noteMetadataSchema>;

function noteKey(id: string): string {
	return `${NOTE_PREFIX}${id}`;
}

// UUIDs are case-insensitive, but KV keys are case-sensitive, so always use lowercase for lookups.
function canonicalNoteId(id: string): string {
	return id.toLowerCase();
}

function toolError(text: string) {
	return {
		isError: true as const,
		content: [{ type: "text" as const, text }],
	};
}

function parseStoredNote(raw: string): Note | null {
	try {
		const parsed = noteSchema.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : null;
	} catch {
		// Malformed JSON is treated like a schema mismatch so callers get an actionable error.
		return null;
	}
}

// Runs once per request: never move this instance, or request state, to module scope.
export function createServer(env: Env): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "1.0.0",
	});

	server.registerTool(
		"list_notes",
		{
			title: "List notes",
			description:
				"List saved notes as short summaries (ID, title and creation time), a page at a time. Use this to browse notes or find a note's ID; use get_note to read one note's full text.",
			inputSchema: listNotesInputSchema,
			outputSchema: listNotesOutputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ limit, cursor }) => {
			try {
				const page = await env.NOTES.list({ prefix: NOTE_PREFIX, limit, cursor });
				const summaries: Array<z.infer<typeof noteSummarySchema>> = [];

				for (const key of page.keys) {
					const id = noteIdSchema.safeParse(key.name.slice(NOTE_PREFIX.length));
					const metadata = noteMetadataSchema.safeParse(key.metadata);
					if (!id.success || !metadata.success) {
						console.warn("Skipping a note with an invalid key or metadata", key.name);
						continue;
					}
					summaries.push({ id: id.data, ...metadata.data });
				}

				const nextCursor = page.list_complete ? null : page.cursor;
				const lines = summaries.map(
					(note) => `- ${note.id}: ${note.title} (created ${note.createdAt})`,
				);
				const text =
					summaries.length === 0
						? nextCursor
							? `No valid notes on this page. Call list_notes with cursor "${nextCursor}" to continue.`
							: "No notes found. Use create_note to add one."
						: `Notes (${summaries.length}):\n${lines.join("\n")}${
								nextCursor
									? `\nMore notes are available. Call list_notes with cursor "${nextCursor}" to see the next page.`
									: ""
							}`;

				return {
					content: [{ type: "text", text }],
					structuredContent: { notes: summaries, nextCursor },
				};
			} catch (error) {
				console.error("Failed to list notes", error);
				return toolError(
					"Could not list notes from storage. If you passed a cursor, call list_notes without a cursor to start from the first page, or try again.",
				);
			}
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Get a note",
			description:
				"Return one saved note's full title and body by ID. Use when you already have a note ID from create_note or list_notes; use list_notes if you need to find the ID.",
			inputSchema: noteIdInputSchema,
			outputSchema: noteSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const noteId = canonicalNoteId(id);
			try {
				const raw = await env.NOTES.get(noteKey(noteId));
				if (raw === null) {
					return toolError(
						`Note "${noteId}" was not found. Use list_notes to find a valid note ID.`,
					);
				}

				const note = parseStoredNote(raw);
				if (!note) {
					console.error("Stored note has an unexpected format", noteId);
					return toolError(
						`Note "${noteId}" is stored in an unreadable format. Use list_notes to find another note.`,
					);
				}

				return {
					content: [
						{
							type: "text",
							text: `Note "${note.title}" (${note.id}), created ${note.createdAt}:\n\n${note.body}`,
						},
					],
					structuredContent: note,
				};
			} catch (error) {
				console.error("Failed to read note", noteId, error);
				return toolError("Could not read the note from storage. Please try again.");
			}
		},
	);

	server.registerTool(
		"create_note",
		{
			title: "Create a note",
			description:
				"Create and save a new note with a title and body, returning its new ID. Use when the user asks to write, add or save a note. Each call creates a separate note; use get_note to read an existing note.",
			inputSchema: createNoteInputSchema,
			outputSchema: noteSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ title, body }) => {
			const note: Note = {
				id: crypto.randomUUID(),
				title,
				body,
				createdAt: new Date().toISOString(),
			};
			const metadata: NoteMetadata = { title: note.title, createdAt: note.createdAt };

			try {
				await env.NOTES.put(noteKey(note.id), JSON.stringify(note), { metadata });
				return {
					content: [{ type: "text", text: `Created note "${note.title}" with ID ${note.id}.` }],
					structuredContent: note,
				};
			} catch (error) {
				console.error("Failed to save note", note.id, error);
				return toolError("Could not save the note to storage. Please try again.");
			}
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete one saved note by ID. Use only when the user asks to remove or delete a note; use list_notes first if you do not know its ID. If the note does not exist, nothing is deleted and the tool returns an error suggesting list_notes.",
			inputSchema: noteIdInputSchema,
			outputSchema: deleteNoteOutputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const noteId = canonicalNoteId(id);
			const key = noteKey(noteId);
			try {
				const raw = await env.NOTES.get(key);
				if (raw === null) {
					return toolError(
						`Note "${noteId}" was not found, so nothing was deleted. Use list_notes to find a valid note ID.`,
					);
				}

				const note = parseStoredNote(raw);
				await env.NOTES.delete(key);

				if (!note) {
					console.error("Deleted an unreadable note record", noteId);
					return {
						content: [
							{
								type: "text",
								text: `Removed the unreadable record for note "${noteId}". Its stored content could not be read, so no title is available.`,
							},
						],
						structuredContent: { id: noteId, title: null, deleted: true },
					};
				}

				return {
					content: [{ type: "text", text: `Deleted note "${note.title}" (${noteId}).` }],
					structuredContent: { id: noteId, title: note.title, deleted: true },
				};
			} catch (error) {
				console.error("Failed to delete note", noteId, error);
				return toolError("Could not delete the note from storage. Please try again.");
			}
		},
	);

	return server;
}
