# Step 00 Notes: Readiness Check

## My tool versions

Checked on my Windows PC:

- Node.js: v24.24.0 (needs 24.22.1 or later)
- npm: 11.21.3
- Git: 2.53.0.windows.1
- Cloudflare CLI (`cf`): 1.1.0 (`npx cf --version`)

## The seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Passed. My fork and local clone are verified. I reviewed the changes in GitHub Desktop before committing. I committed them with the message `step-00: readiness check`, created the tag `step-00-done`, and pushed the commit and the tag to origin. I did all of these Git operations myself in GitHub Desktop. | The main README section "Set up: fork, clone and sync". I have not done the commit, tag and push lessons yet. |
| 2. The terminal | Passed. I verified my tools on my Windows PC: Node.js v24.24.0, npm 11.21.3, Git 2.53.0.windows.1 and Cloudflare CLI 1.1.0, and the `npx cf --version` check finished with exit code 0. I tested a PowerShell variable with `$env:STOCKROOM_ENV = "dev"`. It printed `dev` in the same session, but a newly opened PowerShell window printed nothing, because `$env:` variables are temporary and last only for the current session. | The Terminal section: terminal commands, environment variables, session-specific variables and the Cloudflare CLI. I also did the practical tests. |
| 3. Reading TypeScript | Passed. I read the `checkStock` code and worked out my answers by reading it, without running it. I understood its types, Zod validation, async/await and fetch. A decimal quantity such as 2.5 fails the integer check, so the function returns `ok: false` with the validation message before any request is sent. `await` makes the function wait for the fetch response before it uses it. An HTTP 404 makes `res.ok` false, so the function returns `Stock service answered 404`. | TypeScript concepts: types, Zod validation, async/await, fetch, return statements and comparison operators. I also reviewed the practical examples. |
| 4. HTTP, JSON and APIs | Passed. I sent a GitHub API request for the repo and got 200 OK. The `content-type` was `application/json` and `default_branch` was `main`. I understand that a repo that does not exist returns 404 Not Found. I also understand that an `Authorization: Bearer` header sends an access token or key with a request, so the server can identify and authorize the requester. | HTTP, JSON, APIs, request and response parts, headers and status codes. I also did the practical GitHub API test. |
| 5. SQL basics | Passed. I practised reading a query that uses SELECT, SUM, JOIN, WHERE and GROUP BY, and I worked out its result by hand instead of running it. The `customers` and `orders` tables are joined through `orders.customer_id`, which points to `customers.id`. `WHERE o.total > 100` keeps the orders of 300 and 200 and removes the order of 50, so Lahore Traders does not appear. The query returns one row: Karachi Foods with sales of 500. I identified `customers.id` as the primary key and `orders.customer_id` as the foreign key. | SQL basics: SELECT, SUM, JOIN, WHERE, GROUP BY, primary keys and foreign keys. I also worked through the practical query. |
| 6. Keeping secrets safe | Passed. I inspected `.gitignore` and verified the rules `.dev.vars`, `.dev.vars.*` and `!.dev.vars.example`. I understand that `.dev.vars` stores local secrets such as `NEON_URL`, and that the example file is allowed in git because it holds only placeholders, not real secrets. In production I manage secrets with the Cloudflare CLI, for example `cf workers secrets update NEON_URL`. If a real secret is exposed, I must rotate or revoke it, because deleting it from git history is not enough. | Keeping secrets safe: `.dev.vars`, `.gitignore`, secret rotation and Cloudflare production secrets. |
| 7. Working with Claude in a Claude project | Passed. My project has my local `learn-mcp` folder and my GitHub fork, and its instructions say never to commit or push. The `build-mcp-server` skill recommended a remote Streamable-HTTP server on Cloudflare Workers and edited no files. GitHub Desktop shows no commit I did not make. The commit history check is still pending until I commit myself. Details are in "Check 7 details" below. | Claude project setup, project instructions, permissions, skills and safe working practices. I also tested the `build-mcp-server` skill and reviewed what Claude can reach. |

## Check 7 details

- I use Claude Desktop on the Free plan, not Claude Code. My local `learn-mcp` folder is connected to Claude through the filesystem.
- Claude can read and edit files inside that permitted folder. It cannot reach other folders on my computer.
- Claude cannot run terminal commands on my computer. I run those myself.
- I manage all Git operations myself through GitHub Desktop.
- Claude must never commit, push, tag, publish or create pull requests.
- Folder access can differ from one thread to another, so I check what Claude can really reach in each thread.
- The commit history check in GitHub Desktop is still pending until I make my own first commit.

## Reflection

1. What I learned: I learned how to use Claude Desktop safely with my local bootcamp project and how to control its permissions.
2. What was hard: Understanding the differences between Claude Desktop Free and Claude Code was challenging. I got past it by checking what Claude can really reach in each thread.
3. What I will learn next: I will continue learning how to build, test and deploy MCP servers while keeping control of my files and Git operations.
