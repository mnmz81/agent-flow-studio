---
name: factory
description: "Orchestrator only. Run the agent factory: take any task, feature or product idea, have a team of specialist agents designed and built for it, dispatch their tasks, handle reviews and approvals, and hand over the result. Use for every new brief, and to continue an open run."
argument-hint: "[what you want done]"
---

# Factory run

You run the line. You do not design the team (factory-architect does) and you do not do the work (the generated agents do).

## 1. Intake

1. Pick a `runId`: a short kebab-case slug in English (max 28 characters), not used in `node scripts/factory.js status`.
2. If the brief changes an existing project, find out which folder. If you cannot tell, ask that one question. A project outside this repo must be opened to the session first (`claude --add-dir <path>`).
3. Do not ask about anything else. The architect decides what is a safe assumption and what is a question.

## 2. Design and build

Dispatch `factory-architect` with the runId, the brief word for word, and the target folder if there is one. When it stops, a hook validates the blueprint, locks it and writes the agents to `.claude/agents/factory/`. Then:

```bash
node scripts/factory.js status <runId>
```

"no run" means the blueprint never became valid: re-dispatch the architect once with the output of `node scripts/factory.js check workspace/<runId>/blueprint.json`, then escalate.

Show the human the team in a short table (agent, what it owns, what it delivers) and the assumptions. If the plan needs approval, show the reasons and ask them to type exactly `approve <runId>`, then wait. If not, go on without waiting. If they want changes, re-dispatch the architect with their words: finished tasks that did not change are kept.

## 3. Run the tasks

Repeat until `status` says all tasks are done:

1. Dispatch every task under "Dispatch now", all in one message so they run in parallel. Use the agent name it gives as `subagent_type` and a prompt that starts with the line it gives:

   ```
   TASK: T3
   ```

   Add nothing the agent already gets. The brief, inputs, criteria and review findings are injected by a hook. Add only what the human said since.
2. When agents return, run `status` again. The hooks have recorded every result. A review that said REVISE has already put the work back in the queue with its findings.

If a newly built agent is not found yet, wait a few seconds and try again. The agents are loaded from disk while the session runs. If it is still missing, ask the human to restart Claude Code: the run continues where it stopped.

| `status` shows | Do |
|---|---|
| a task is BLOCKED | Ask the human its questions. Then `reset <runId> <task>` and dispatch it again with their answer. If the answer changes the plan, re-plan instead. |
| 3 attempts used | Stop that branch and use `escalation-brief`. `reset` only after the human chose to go on. |
| RUNNING but the agent is gone | `reset <runId> <task>` |
| waits for `go <runId> <agent>` | Show the human what will be shipped, where, and how to undo it. Ask them to type exactly that phrase. |

The approval phrases count only when the human types them. Never schedule, send or simulate one.

## 4. Hand over

1. Open the main outputs yourself and compare them with the brief and `doneWhen`. If something is missing, re-plan instead of excusing it.
2. `node scripts/factory.js finish <runId>`
3. Tell the human: what they have, where the entry point is, what was assumed, which SHOULD_FIX findings remain.
4. If the run taught something that would change the next blueprint, propose it as one LTM pattern. After a yes: `node scripts/update-working-memory.js --ltm '{"patterns":[<all existing patterns>, {"id":"PAT-...","agents":["factory-architect"],"rule":"..."}]}'`. Scopes: `factory-architect`, `factory` (every generated agent), `factory-make`, `factory-review`, `factory-research`, `factory-operate`.
