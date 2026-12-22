# Step 02 notes

Live server: https://learn-mcp-step-02.an7189300.workers.dev/mcp

## Run, test and deploy

Run these from `step-02-tool-design/`:

```bash
npm install
npm run dev        # local server at http://localhost:5173/mcp
npm test -- --run  # 10 tests in the Workers runtime
npm run typecheck
npm run check
npm run deploy     # builds and deploys learn-mcp-step-02
```

If the Cloudflare CLI is not signed in yet, run `npx cf auth login` first. `cloudflare.config.ts` defines Worker `learn-mcp-step-02` and binds Workers KV as `NOTES`. Notes are stored in KV, not Worker memory. The server has no authentication yet, so use only fictional test data.

## Bad tool design comparison

The deliberately bad tool lives in `src/bad-tool-example.ts` and is never registered on the server. It is a poor alternative to `create_note`:

| Design choice | Bad tool: `save`                                                           | Good tool: `create_note`                                                                                 |
| ------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Name          | `save` could mean saving anything and does not say what is being created.  | `create_note` names the action and the object clearly.                                                   |
| Description   | None, so the model gets no guidance about when to call it or what it does. | Explains that it creates and saves a note and tells the model to use `get_note` to read an existing one. |
| Input schema  | One optional `data: unknown` field, with no required fields or limits.     | Requires trimmed `title` and `body` fields with explicit length limits.                                  |
| Result        | A generic "Saved." message.                                                | Returns the created note in `structuredContent` with an ID and a readable text summary.                  |

Claude and ChatGPT choose tools from the names, descriptions, and input schemas returned by `tools/list`. A vague name and missing description make the model guess when the tool applies, while a loose schema gives it no reliable contract for building valid arguments. `create_note` is chosen more reliably because its name, description, and schema all point to the same specific action and tell the model which sibling tools to use instead.

## MCQ Practice and Reflection

### Step 02 — MCQ Practice Results

Practice: 1 B, 2 B, 3 C, 4 D, 5 A, 6 B, 7 D, 8 A, 9 C, 10 D, 11 A, 12 C, 13 D, 14 A, 15 B

I completed all 15 MCQs to review my understanding of Step 02 concepts.

**Final Score: 13/15 (86.7%)**

| Q#  | Selected Answer | Correct Answer | Result    |
| --- | --------------- | -------------- | --------- |
| Q1  | B               | B              | Correct   |
| Q2  | B               | A              | Incorrect |
| Q3  | C               | C              | Correct   |
| Q4  | D               | D              | Correct   |
| Q5  | A               | A              | Correct   |
| Q6  | B               | B              | Correct   |
| Q7  | D               | D              | Correct   |
| Q8  | A               | A              | Correct   |
| Q9  | C               | C              | Correct   |
| Q10 | D               | D              | Correct   |
| Q11 | A               | A              | Correct   |
| Q12 | C               | C              | Correct   |
| Q13 | D               | D              | Correct   |
| Q14 | A               | C              | Incorrect |
| Q15 | B               | B              | Correct   |

### Important Revision — Q2

**Question:** A learner sends one message in their bootcamp project: "Add the delete confirmation to step 2, and also explain what a Zod enum is."

**Correct answer: A.** The coordinator answers a quick question in the project conversation and sends new work to a thread, telling the learner which.

I chose B, but one message does not become one thread that handles both tasks. Quick questions are answered in the project conversation, while new work is sent to a thread.

### Important Revision — Q14

**Question:** A tool named `get_exchange_rate` reads information from an external API but does not modify any data.

**Correct annotations:**

- `readOnlyHint: true` — The tool only reads information and does not change data.
- `openWorldHint: true` — The tool interacts with an external system or API.

I need to remember that read-only behavior and external-world interaction describe two different properties.

### Learning Outcome

This practice helped me revise MCP tool design, Zod validation, Workers KV consistency, tool annotations, security, and Claude Code prompting.

**Practice status:** Completed — 13/15 correct.

### Three Reflection Lines

1. I learned that clear tool names, detailed descriptions, and strict Zod schemas help AI models select and use MCP tools correctly.
2. I found it difficult to understand MCP tool annotations, structured outputs, error handling, and why user-provided content must be treated as untrusted data. I improved my understanding by studying the examples, testing the tools, and reviewing the results.

3. I want to improve my understanding of `readOnlyHint` and `openWorldHint`, especially when tools interact with external APIs. I also want to learn the new concepts introduced in the upcoming bootcamp steps through the official Panaversity repository and practical exercises.
