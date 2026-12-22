# Agent Flow Studio

A factory of agents on top of Claude Code. Send it anything: a task, a feature, an idea for a product. It designs a team for that brief, gives every agent one area of responsibility, builds the agents, runs them, and has other agents check the work before you get it.

```mermaid
flowchart TD
  B[Your brief] --> A[factory-architect designs the team]
  A --> V{Blueprint valid?}
  V -- no --> A
  V -- yes --> F[Agents are built]
  F --> H{Risky or unclear?}
  H -- yes --> Y[You type: approve run-id] --> T
  H -- no --> T[Agents work, in parallel where possible]
  T --> R{Another agent reviews}
  R -- revise, up to 3 attempts --> T
  R -- pass --> D[Result in workspace/run-id/]
  D -. only if you asked to ship .-> G[You type: go run-id agent] --> O[Operate agent publishes]
```

## Use it

1. Once per clone, turn on the secret-blocking commit hook: `git config core.hooksPath .githooks`
2. Open Claude Code in this folder and write what you want, in any language. For example:
   - "I have an idea for an app that helps neighbors share tools"
   - "Research which CRM fits a clinic with 5 people and write me a recommendation"
   - "Add CSV export to my project in ../my-app" (start with `claude --add-dir ../my-app`)
3. You see the team and its assumptions. A risky or unclear plan waits until you type `approve <run-id>`. Any other plan starts at once.
4. The result is in `workspace/<run-id>/`. Close the session whenever you like: an open run continues in the next one.

`node scripts/factory.js status` shows every open run: the team, each task, and what it waits for.

## The specialists

`.claude/roles.json` is the library. Each specialist owns one area:

| Area | Specialists |
|---|---|
| Understand | market-researcher, domain-expert, codebase-analyst |
| Decide and design | product-strategist, requirements-analyst, ux-designer, software-architect |
| Make | backend-developer, frontend-developer, data-analyst, writer |
| Check | qa-engineer, code-reviewer, security-reviewer, fact-checker, critic |
| Ship | release-operator |

The architect takes 2 to 12 agents, adds instructions for your brief, and invents a specialist when the library has none. **To add your own**, add an entry to `.claude/roles.json` with `kind` (`research`, `make`, `review` or `operate`), `owns` and `instructions`.

## What keeps it safe

- Hooks, not prompts, enforce the rules: an agent writes only its own files, runs only its granted commands, and starts only when its inputs are done.
- Nobody reviews their own work, and nothing is built on work that has not passed its review.
- Only an `operate` agent can push, publish or deploy, and only after you type its release phrase. No agent can write an approval.
- Commands run in an OS sandbox that cannot change the factory itself.
- Briefs, products and run state are git-ignored, because this repo is public.

## The Angular line

The original pipeline is still here as a fixed line for Angular features that go to production: SRS, TDD implementation, AI review, staged rollout. Ask for it by name. It is described in `.claude/skills/angular-pipeline/SKILL.md` and `designs/`.

## Tests

- `scripts/test-hooks.sh`: everything, without a model
- `node scripts/factory-dry-run.js`: one brief through the factory, step by step
- `node scripts/dry-run.js`: one brief through the Angular line

## Status

Both lines pass their dry runs. The next milestone is a first real run of each with live agents.
