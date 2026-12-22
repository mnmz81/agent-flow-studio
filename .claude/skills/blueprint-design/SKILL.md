---
name: blueprint-design
description: "Design a team of agents for any brief and write it as a factory blueprint: choose specialists from .claude/roles.json, give each its own area, split the work into tasks with files and checkable criteria. Use when planning or re-planning a factory run."
---

# Blueprint design

## 1. Pick the team

Read `.claude/roles.json`, the specialist library. Start an agent from a specialist with `"base": "<name>"`: it brings its kind, area of responsibility and working rules, and you add what is specific to this brief. If the brief needs a specialist the library lacks (a lawyer's eye, a game balancer, a chemistry teacher), invent it: leave `base` out and write `kind`, `owns` and `instructions` yourself.

- **Size the team to the work.** A small fix is 2 agents. A product idea is usually 5 to 9. The limit is 12. An agent earns its place only when it owns an area nobody else covers.
- **One area each.** `owns` never overlaps. Two agents from the same base need their own `owns` ("the API", "the background jobs").
- **Add the specialist reviewer the risk calls for.** Personal data or login: `security-reviewer`. Published claims: `fact-checker`. Software: `qa-engineer`. Several outputs that must agree: `critic`.

| kind | can | cannot |
|---|---|---|
| `research` | read files, search the web, write its report | run commands |
| `make` | read, write inside `writes`, run its `commands` | reach the outside world |
| `review` | read, run its `commands`, write its report, send work back | change the work |
| `operate` | everything in `make`, plus push, publish, deploy | start before the human releases it |

Use `operate` only when the brief asks for something to be shipped.

## 2. Split the work

- Agents share nothing but files. Whatever the next agent needs must be in an `outputs` file.
- Put independent tasks side by side, so they run in parallel. Two parallel tasks never write the same file.
- Every `make` task is covered by a review task from another agent. Whatever builds on made work depends on its review too.
- Review early what everything else rests on (the spec, the design), not only the end result.
- `acceptance` is what a stranger could check with the file open: "every endpoint in api.md has a test in tests/", not "good quality".
- End with a task that leaves one entry point for the human (a README, a summary, the document itself).

## 3. Write the file

```json
{
  "runId": "bakery-orders",
  "title": "Order page for a small bakery",
  "brief": "<the human's words, unedited>",
  "goal": "One sentence: what exists at the end and for whom",
  "language": "Hebrew",
  "doneWhen": ["A customer can place an order on a phone and the bakery sees it"],
  "assumptions": ["No online payment in the first version"],
  "openQuestions": [],
  "risk": "low",
  "agents": [
    { "name": "spec", "base": "requirements-analyst", "role": "Turn the brief into a spec for version one", "instructions": ["Pickup only, no delivery"] },
    { "name": "builder", "base": "frontend-developer", "owns": "The order page and its small server", "role": "Build the order page", "instructions": ["Plain Node and HTML, no framework"], "writes": ["workspace/bakery-orders/app/"], "commands": ["node", "npm test"] },
    { "name": "tester", "base": "qa-engineer", "role": "Judge the spec and the page", "instructions": ["Check a 360 px wide screen"], "commands": ["node", "npm test"] }
  ],
  "tasks": [
    { "id": "T1", "agent": "spec", "title": "Write the spec", "dependsOn": [], "outputs": ["workspace/bakery-orders/spec.md"], "acceptance": ["Every behavior has a Given/When/Then"] },
    { "id": "T2", "agent": "tester", "title": "Review the spec", "dependsOn": ["T1"], "reviews": ["T1"], "outputs": ["workspace/bakery-orders/reviews/spec.md"], "acceptance": ["Each requirement is marked testable or not"] },
    { "id": "T3", "agent": "builder", "title": "Build the page", "dependsOn": ["T1", "T2"], "outputs": ["workspace/bakery-orders/app/README.md", "workspace/bakery-orders/app/server.js"], "acceptance": ["npm test passes", "README gives the one command that starts it"] },
    { "id": "T4", "agent": "tester", "title": "Test the page", "dependsOn": ["T3"], "reviews": ["T3"], "outputs": ["workspace/bakery-orders/reviews/app.md"], "acceptance": ["Every Given/When/Then in the spec was run, with its result"] }
  ]
}
```

- **Paths** are relative to the factory repo, or absolute inside `target`. By default everything lives in `workspace/{runId}/`.
- **`target`**: only when the brief changes an existing project. Its path; agents may then get `writes` inside it.
- **`language`**: the language the human wrote in, unless they asked for another.
- **`risk`**: `high`, with a `riskReason`, for money, login, personal data, deletion, legal or medical content, or anything hard to undo.
- **`commands`** are prefixes, and each agent gets the fewest it needs. Building and testing on this machine (`node`, `python3`, `npm test`, `npm run build`, `pytest`, `cargo test`, `git commit`) is free. Anything that downloads code (`npm install`, `npx <tool>`) makes the plan wait for the human's approval, so ask for it only when the work needs it. Shells, `rm` and `sudo` are never granted.
- **`skills`** (optional): names from `.claude/skills/` that fit the role. The Angular ones suit Angular work only.

A `high` risk, an open question, a `target` or an unusual command pauses the run for the human's approval. Otherwise it starts at once.
