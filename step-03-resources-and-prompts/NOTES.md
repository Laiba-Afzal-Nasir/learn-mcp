# Step 03 notes: Resources and Prompts: The Other Two MCP Primitives

Live server: https://learn-mcp-step-03.an7189300.workers.dev/mcp
Route: FDE Hackathon
Hours: in class 0 · at home ~6 · total ~6

## What I built and how to run it

Step 3 adds two things to the step 2 notes server, without changing its four tools (`list_notes`, `get_note`, `create_note`, `delete_note`):

- **Notes as resources.** Each note is exposed at `note://<id>` through one resource template, `note://{id}`. `resources/list` returns up to 200 stored notes as resources (title, creation time, `text/plain`), and `resources/read` returns the note's body. A missing, invalid or unknown note URI returns JSON-RPC `-32602` (Invalid params), never empty contents. Creating or deleting a note calls `handler.notify.resourcesChanged()`, which sends `notifications/resources/list_changed` to clients holding an open `subscriptions/listen` stream on the same handler.
- **One prompt, `summarize_notes`.** It has an optional `tag` argument (trimmed, 1 to 100 characters). `prompts/get` returns a single user message that tells the model to find notes with `list_notes`, read them with `get_note` or from any attached `note://<id>` resource, and summarize them. With a `tag`, the model is told to include only notes matching that tag and to say plainly if none match. The prompt handler only builds messages; it never reads KV or writes a summary itself.

Run these from `step-03-resources-and-prompts/`:

```bash
npm install
npm run dev        # local server at http://localhost:5173/mcp
npm test -- --run  # 16 tests in the Workers runtime
npm run typecheck
npm run check
npm run deploy     # builds and deploys learn-mcp-step-03
```

`cloudflare.config.ts` defines Worker `learn-mcp-step-03` with its own `NOTES` Workers KV namespace. There is no authentication yet, so use only fictional test data. The deployed server is at the `Live server` URL above.

### Testing resources, prompts and notifications

Inspect the deployed server (or use `http://localhost:5173/mcp` while `npm run dev` is running):

```bash
npx @modelcontextprotocol/inspector --server-url https://learn-mcp-step-03.an7189300.workers.dev/mcp --transport http
```

The **Resources** tab lists and reads `note://<id>` resources and shows the `note://{id}` template; the **Prompts** tab shows `summarize_notes`.

The handler's notification bus is in memory on the module-level `createMcpHandler` instance. `handler.notify.resourcesChanged()` therefore reaches only `subscriptions/listen` streams held by that same handler in the same Worker isolate; clients that are not listening, or that are served by another isolate, receive nothing. That is acceptable for this step because `notifications/resources/list_changed` is only a hint that a client's resource list is stale: clients can call `resources/list` again at any time, and creates and deletes still update KV for later reads.

With `npm run dev` running, keep a subscription stream open in the first terminal:

```bash
curl -N -sS http://localhost:5173/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: subscriptions/listen" \
  --data-raw '{"jsonrpc":"2.0","id":1,"method":"subscriptions/listen","params":{"notifications":{"resourcesListChanged":true},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"step-03-curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

It prints `notifications/subscriptions/acknowledged` and stays open. In a second terminal, create a note while that stream is open:

```bash
curl -sS http://localhost:5173/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: tools/call" \
  -H "Mcp-Name: create_note" \
  --data-raw '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_note","arguments":{"title":"Notification test","body":"Created while the subscription stream is open."},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"step-03-curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

The first terminal then prints `notifications/resources/list_changed`; stop it with Ctrl+C.

## My decisions

- I tested Claude Code's suggestions at multiple points against the Step 03 requirements and mostly approved them after testing.
- Claude.ai successfully connected to the MCP server. The `summarize_notes` prompt was selected and run with the optional `tag` left blank; it summarized both notes using `list_notes` and `get_note`. Claude.ai's tested interface did not visibly expose a way to attach resources.
- ChatGPT Free successfully connected to the MCP server and used `list_notes` to retrieve both notes. The tested ChatGPT interface did not expose Resources or the `summarize_notes` prompt option.
- MCP Inspector successfully displayed both resources (`hi` and `hello`), their resource URIs, the resource template, and the `summarize_notes` prompt.
- `list_notes` is a tool, while resource discovery and reading use separate MCP methods (`resources/list`, `resources/templates/list` and `resources/read`). Their absence from ChatGPT's exposed tool list does not mean the server implementation is broken.
- Evidence for resources and prompts comes from MCP Inspector, not from direct ChatGPT screenshots; ChatGPT itself did not display resources or prompts in the tested interface.

## Tool, resource or prompt?

Every feature the server exposes, the primitive it uses, and why:

| Feature                                | Primitive                                                                 | Who chooses it                        | Why it belongs there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_notes`                           | Tool (`readOnlyHint: true`, `idempotentHint: true`)                       | The model                             | Lists notes as short summaries (ID, title, creation time) a page at a time, with `limit` and an opaque `cursor`. The model calls it when it needs to browse notes or find an ID mid-task, for example when `summarize_notes` tells it to follow `nextCursor`. It is not a resource because the host or user, not the model, chooses which resource to attach; the host already gets a picker list from `resources/list`. It is not a prompt because a prompt is a user-started message template, not a query the model runs.                                                                                                                                                                |
| `get_note`                             | Tool (`readOnlyHint: true`, `idempotentHint: true`)                       | The model                             | Returns one note's full title, body and creation time by ID, with structured content. The model calls it after `list_notes` or `create_note` gives it an ID. It stays a tool even though `note://{id}` exposes the same note: the model cannot rely on reading resources on its own, so `get_note` is the model's route to the text while the resource is the user's route to attach it. Both use the shared `loadNote` helper so they agree on what a readable note is.                                                                                                                                                                                                                    |
| `create_note`                          | Tool (`destructiveHint: false`, `idempotentHint: false`)                  | The model                             | Writes a new note to KV and returns its new ID. Each call creates a separate note, so it is not idempotent. Its side effect puts it firmly in tools: resources are read-only and prompts only build messages. The model calls it when the user asks to write, add or save a note, and it announces the new resource with `notifyNotesChanged()` after the write succeeds.                                                                                                                                                                                                                                                                                                                   |
| `delete_note`                          | Tool (`destructiveHint: true`, `idempotentHint: true`)                    | The model                             | Permanently deletes one note by ID. Like `create_note`, its side effect means only a tool can do it; it is model-chosen when the user asks to remove a note. It returns a recoverable error for an unknown ID and announces a list change only when a record was actually removed.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `note://{id}` resource template        | Resource (`resources/list`, `resources/templates/list`, `resources/read`) | The host app or the user              | Each note is read-only data at a fixed URI: the list gives the title, creation time and `text/plain` type, and `resources/read` returns the note's body. The host or user decides which note to attach to a conversation, such as a rep attaching an account's note. It is not a tool because the model should not be the one choosing to attach data; it is not a prompt because it is data, not a message template. Missing, invalid or unknown URIs return JSON-RPC `-32602`, never empty contents.                                                                                                                                                                                      |
| `notifications/resources/list_changed` | Part of resources (not a fourth primitive)                                | The server announces; clients re-list | Creating or deleting a note calls `handler.notify.resourcesChanged()`, which sends this notification to open `subscriptions/listen` streams. It belongs to the resources capability (`resources.listChanged: true`) and only says the resource list is stale, so clients know to call `resources/list` again. It is a hint: clients can list at any time, and here it reaches only streams open on the same handler, which is fine for this step.                                                                                                                                                                                                                                           |
| `summarize_notes` (optional `tag`)     | Prompt                                                                    | The user                              | A named message template with one optional string argument. The user picks it from the client's prompt menu; `prompts/get` returns one user message that tells the model to find notes with `list_notes`, read them with `get_note` or from attached `note://{id}` resources, and summarize them in the chat (only notes matching `tag` when given). The handler only builds messages: no KV reads, no side effects, and no note text embedded, so untrusted note content never becomes part of the template. It is not a tool because the user, not the model, starts it. The `tag` argument is only a hint to the model: notes have no tag field, so the model matches against note text. |

`src/bad-tool-example.ts` is deliberately not registered on the server, so it is not a feature of the live surface.

### What should move

- **`summarize_notes`'s procedure should become a skill over MCP in step 10.** The prompt works as a small one-click request, but reusable know-how ("how to summarize the notes well", and later "prepare the monthly sales review") belongs in a `skill://` skill that the model loads when the task matches. That way it works in any client that supports skills without the user remembering to pick a menu item, and the server updates it next to the tools it describes. Keep the prompt only as the menu entry if Stockroom still wants one; the procedure's durable home is the skill.
- **Nothing should move between tools and resources.** `get_note` and `note://{id}` look like duplicates but serve different controllers: the model calls `get_note` (with `list_notes`) on its own, while the host or user attaches `note://{id}`. Removing either would leave one side without a route to the note. `list_notes` stays a tool even though `resources/list` lists notes, because only the model can use its cursor and summaries, while `resources/list` is the host's picker (capped at 200 notes because the SDK's template list callback has no cursor; the full list is always reachable through `list_notes`).
- **Two things to revisit later, not move:** `delete_note` should confirm with the user through elicitation once step 16 adds it, and from step 4 on both `get_note` and `resources/read` must enforce the same tenant and ownership checks, since they are two routes to the same note.

## Prompts vs. skills over MCP

### Why MCP prompts are rarely used today

Prompts are still part of the MCP specification (2026-07-28) and are not deprecated, but few servers expose them, and MCP's maintainers say they have mostly fallen out of use. The reasons come from how a prompt works:

- **Only the user can pick one.** A prompt is a named message template with string arguments. The client surfaces it as a slash command or menu item, and the user has to notice it, choose it and fill in its arguments. The model cannot decide to use a prompt on its own.
- **Client support varies.** Hosts differ in whether and how they show prompts. If a client does not surface prompts, or buries them, a server that relies on them cannot reach the user at all.
- **A prompt is just a starting message.** `prompts/get` returns `messages[]` (text, images, embedded resources or resource links) built from the template. It has no side effects, ships no supporting files or scripts, and cannot carry a multi-step procedure that the model loads when it is needed. The procedure lives only in that one conversation.
- **Users have to remember it exists.** Because the model never loads a prompt by itself, every use depends on the user recalling the menu item and choosing it. For reusable know-how, that is backwards: the server knows which procedures it supports and the model can tell when a task matches one.

So prompts remain useful for small, deliberate, one-click tasks such as `summarize_notes`, where the user wants to start a particular request. For procedures that should travel with the server and be applied whenever they fit, servers now use **skills over MCP** (step 10).

### How a skill served over MCP differs

A **skill** is packaged know-how: a folder containing a `SKILL.md` file with `name` and `description` frontmatter followed by the steps, plus optional supporting files (references, scripts, assets). It follows the open Agent Skills standard. The **Skills over MCP** extension (`io.modelcontextprotocol/skills`, in beta) lets an MCP server serve skills: `skills/list` returns each skill's `skill://` URI, its frontmatter and a manifest of every file with its size and SHA-256 digest; `skills/get` returns one entry; and `resources/read` reads `SKILL.md` and its supporting files. Skills are therefore built on the **resources** primitive, like this step's `note://{id}` resources, not on prompts.

|                      | Prompt (`summarize_notes`)                                                                                                 | Skill over MCP (step 10)                                                                                                                                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Who picks it**     | The user, from the client's menu or slash command. The model never chooses it.                                             | The model, based on the skill's name and description when the work matches, or the user explicitly. The host may ask the user to approve the skill before loading it, and again when its content changes.                                                                                            |
| **When it loads**    | When the user invokes it; its messages land in that conversation and stay there.                                           | Progressively, only when needed: every skill's short name and description are visible up front (about 100 tokens each), the full `SKILL.md` steps load only when the work matches, and supporting files are read only when a step needs them.                                                        |
| **How it is served** | `prompts/list` and `prompts/get` return a message template with its string arguments filled in. No files, no side effects. | `skills/list` and `skills/get` describe the skill and its file manifest; `resources/read` returns `skill://` files. The host verifies content against the manifest, applies approval and tags it with the server it came from. Reading `SKILL.md` with `resources/read` alone does not activate it.  |
| **Across clients**   | Depends on each client showing prompts in its UI, and on the user remembering to pick one; support and presentation vary.  | Travels with the connector under the open Agent Skills standard, so anyone who connects gets the same current playbook with nothing to install, and the server updates it next to its tools. Client support is still rolling out (Claude public beta, ChatGPT partial), so check the support matrix. |

Why skills work better across clients: the procedure comes from the server, versioned beside the tools it describes, and it is loaded through the host's skill mechanism when the model decides it is relevant. It does not rely on a particular client's prompt menu or on the user retyping or re-picking instructions. And because the server knows who is calling (from step 4 on), it can serve a shared skill to every company plus a company-specific skill built from that company's settings, marking caller-specific lists `cacheScope: "private"` — something a static prompt template cannot do.

In this step, `summarize_notes` is deliberately small: the user picks it, optionally types a `tag`, and the server returns one user message telling the model to use `list_notes`, `get_note` and the `note://{id}` resources and then write the summary in the chat. Step 10 shows the modern replacement for reusable procedures: a `monthly-sales-review` skill served as `skill://` resources that the model loads when the task needs it.

## Practice

Practice: 1 B, 2 A, 3 B, 4 C, 5 D, 6 A, 7 B, 8 C, 9 D, 10 D, 11 C, 12 B, 13 A, 14 D, 15 A

**Score:** 13/15 correct (86.7%), 2/15 incorrect.

**Review of the two missed questions (submitted answers kept above):**

- **Q1:** Submitted B; correct D. Resources are data the host app or user attaches to the conversation, not automatically selected by the model.
- **Q10:** Submitted D; correct B. An MCP integration test should create a note, list resources, and read the note back over MCP.

## Reflection

- What I learned: I learned how MCP Tools, Resources, and Prompts work, who controls each primitive, and how to expose notes as resources using URI templates. I also learned how to create prompts, send resource list-changed notifications, and test MCP features through Claude, ChatGPT, and MCP Inspector.
- What was hard, and how I got past it: The challenging part was testing Resources and Prompts across different clients because Claude and ChatGPT did not expose all MCP features in the same way. I overcame this by testing the server with MCP Inspector and comparing the results with both clients.
- What I will learn next on my own: I will explore how MCP authorization works, how to secure resources for individual users, and how to build more advanced MCP features in the upcoming steps.
