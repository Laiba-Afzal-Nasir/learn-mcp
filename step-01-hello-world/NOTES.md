# Step 01 notes: Hello World: A Minimal Remote MCP Server on Cloudflare

Live server: https://learn-mcp-step-01.an7189300.workers.dev/mcp
Route: FDE Hackathon
Hours: Approximately 10 hours

## What I built and how to run it

A stateless remote MCP server on Cloudflare Workers at `/mcp`. It has two read-only tools: `greet` (required `name`) and `get_time` (optional IANA `timezone`; omitted or blank defaults to UTC). The handler is created once for the Worker, while `createServer()` builds a fresh `McpServer` for every request.

Run from `step-01-hello-world/`:

```bash
npm install
npm run dev
```

The local MCP endpoint is `http://localhost:5173/mcp`.

Test:

```bash
npm test -- --run
npm run typecheck
npm run check
```

The Vitest suite runs through `@cloudflare/vitest-plugin` and covers both tools, validation errors, empty and blank time zones, and 20 concurrent `greet` calls.

Deploy:

```bash
npx cf auth login
npx cf deploy
```

Approve the login in the browser if prompted. The deploy output prints the public URL, and clients use:

```text
https://learn-mcp-step-01.an7189300.workers.dev/mcp
```

## My decisions

- I used TypeScript and Cloudflare Workers to build a minimal remote MCP server.
- I used Streamable HTTP with the `/mcp` endpoint.
- I implemented two tools: `greet` and `get_time`.
- I made UTC the default timezone when the timezone is omitted or blank.
- I created a new McpServer instance inside the factory for every request to keep concurrent requests isolated.
- I deliberately did not add authentication because it was not required for this minimal Step 01 implementation. I understand that authentication may become necessary in later steps when the server needs to identify and protect users.

## Practice

I tested both tools using MCP Inspector, checked Asia/Karachi, blank, whitespace-only, and invalid timezone inputs, tested 20 concurrent greet requests using Vitest and the Cloudflare Workers runtime, deployed the Worker, and verified the greet tool in both Claude and ChatGPT.

Practice: 1 B, 2 D, 3 A, 4 A, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C, 11 D, 12 C, 13 A, 14 A, 15 D

### Practice MCQ results

| Question | My answer | Correct answer | Result |
| --- | --- | --- | --- |
| Q1 | B | B | Correct |
| Q2 | D | D | Correct |
| Q3 | A | A | Correct |
| Q4 | A | C | **Incorrect** |
| Q5 | A | A | Correct |
| Q6 | C | C | Correct |
| Q7 | B | B | Correct |
| Q8 | D | D | Correct |
| Q9 | B | B | Correct |
| Q10 | C | C | Correct |
| Q11 | D | D | Correct |
| Q12 | C | C | Correct |
| Q13 | A | A | Correct |
| Q14 | A | A | Correct |
| Q15 | D | D | Correct |

**Final result:** 15 questions in total · 14 correct · 1 incorrect · Score: 93.33%

### Revision note: Q4 (the only incorrect answer)

- **Concept:** Stateless MCP Server.
- **My answer:** A
- **Correct answer:** C
- **Why C is right:** Under the stateless architecture described in this question, each request carries the information needed to process it. The server does not depend on a shared session stored in memory. This helps avoid request-state mixing during concurrent requests.

### Main concepts tested in the MCQs

- **Remote MCP server on Cloudflare Workers:** a Worker exposes the MCP endpoint over public HTTPS so clients such as Claude and ChatGPT can reach it.
- **Streamable HTTP at `/mcp`:** MCP clients send their requests to the `/mcp` route; this minimal Step 01 server uses no authentication.
- **Stateless requests and concurrency:** a stateless server keeps no shared session in memory, and creating a fresh `McpServer` per request keeps concurrent requests isolated (the Q4 concept).
- **Tool design and schemas:** each tool is registered with a clear name and description, a Zod 4 object input schema, an output schema, and read-only/non-destructive annotations.
- **Input validation and recoverable errors:** invalid input is rejected by the schema, an invalid timezone returns a clear `isError: true` result, and an omitted or blank timezone defaults to UTC.
- **Structured content:** tools return a short text summary alongside matching `structuredContent`.
- **Testing and verification:** Vitest runs tests in the Cloudflare Workers runtime through `@cloudflare/vitest-plugin`, including 20 concurrent `greet` calls, and the deployed server is tested in both Claude and ChatGPT.

## Reflection

- What I learned: I learned how to build, test, and deploy a small MCP server on Cloudflare Workers and connect it to Claude and ChatGPT.
- What was hard, and how I got past it: The blank timezone error in MCP Inspector was hard at first, so I fixed the schema, added tests, and made blank input default to UTC.
- What I will learn next on my own: Next, I want to learn how to design clearer MCP tools and use them safely in real projects.
