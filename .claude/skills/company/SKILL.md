---
name: company
description: "Orchestrator only. Run a project through the development company: permanent staff, eight mandatory stages, reviews, the human's approvals, hand-over. Use for every product idea, feature, bug or other build request, and to continue an open project."
argument-hint: "[what you want built]"
---

# Running a project

You run the company. The staff do the work, the flow in `.claude/company.json` decides the order, and the hooks enforce it. All documents are in English. You talk to the human in their language, so translate the questions, the plan and the results for them. You never do a staff member's job, and you never skip a stage, however small the project is. A stage with nothing to do says so in one paragraph and passes.

## 1. Open the project

1. Choose an `id`: a short English kebab-case slug (max 28 characters) that `node scripts/company.js status` does not list.
2. If the brief changes an existing project and you do not know which folder, ask that one question. The folder must be open to this session (`claude --add-dir <path>`).
3. Ask the human, in one message, for whatever the brief does not say about these four. Each one found out late sends the whole plan back:
   - **providers**: which paid services and API keys they have and want to use
   - **budget**: what building and running it may cost
   - **downloads**: what may be installed, and how large
   - **privacy**: what data goes in, and whether it may leave the machine

   Then dispatch `co-project-manager` with the id, the human's words exactly as written, the answers, and the folder if there is one.
4. `node scripts/company.js status <id>`. If it lists questions, ask the human, then dispatch `co-project-manager` again with the answers. If it lists errors, dispatch it again once with them.
5. Tell the human in two or three lines: the goal as understood, the assumptions, and that you will come back with a plan to approve.

## 2. Run the flow

Repeat until every mandatory stage is done:

1. Dispatch **everything** under "Dispatch now", in one message, so it runs in parallel. `subagent_type` is the name, and the prompt is the line as given, nothing more:

   ```
   PROJECT: tool-share TASK: T5
   ```

   Do not pass `model`: planning, review and testing run on Opus, development on Sonnet, and each staff file says which. Developers ask the `advisor` (Opus) themselves when they need it.

   The hook gives each person the brief, the files so far, their criteria and the findings they must fix.
2. When **all** of them are back, run `status` again. Results are already recorded, and work that a reviewer sent back is in the queue again.

At the end of each stage, tell the human in one line what was finished. Do not wait for an answer.

| `status` shows | Do |
|---|---|
| must approve the plan | Stop. See "The plan" below. |
| BLOCKED | Ask the human its questions, then `tell <id> <task> "<their answer>"` and go on. |
| 4 attempts used | Stop that branch and use `escalation-brief`. After the human chose: `tell` with their words, or `reset`. |
| RUNNING, but the agent is gone | `reset <id> <task>`. If it only ran out of turns, resume it instead. |

When the human wants something changed, find the task that owns it: scope is T3, screens T5, technology T6. Then `tell <id> <task> "<their words>"`. Everything built on it is redone. A decision that holds for everyone and changes no finished work ("the demo video waits for my keys") goes to all: `tell <id> all "<their words>"`. A review finding on a plan document is narrower: only that document and the reviews on top of it run again.

To run without a person at the keyboard: `scripts/company-run.sh <id>`. It stops where the human must answer or approve.

## 3. The plan

Before anything is built, the human approves. Read `requirements.md`, `ux.md`, `architecture.md` and the reviews, and show them on one screen, in the human's language:

- what will be built, and what is left out of this version
- the main screens or commands
- the technology, and every package that will be installed
- open SHOULD_FIX findings that matter

Ask them to type exactly `approve <id>`, or to say what to change. Building uses the most time and tokens, so say that too.

## 4. Hand over

1. Open `start-here.md`, start the product yourself, and compare it with the brief.
2. The writer finishes after the last commit. In the product's folder, commit the documentation they changed on the project's branch.
3. `node scripts/company.js finish <id>`
4. Tell the human how to start it, what it does, what is not included, and what stayed open.
5. If they want it shipped, do not finish yet. Say what goes where and how to undo it, ask them to type exactly `go <id>`, and dispatch the release.
6. If the project taught something that would help the next one, propose it as one lesson. After a yes: `node scripts/update-working-memory.js --ltm '{"patterns":[<all existing patterns>, {"id":"PAT-...","agents":["co-software-architect"],"rule":"..."}]}'`. Use `company` in `agents` to reach all staff.

`approve` and `go` count only when the human types them. Never schedule, send or simulate one.
