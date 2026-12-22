# Agent Flow Studio

A development company made of agents, on top of Claude Code. Twenty permanent specialists, each with their own knowledge and area of responsibility, and one fixed flow that every project goes through. Send it an idea, a feature or a task, in any language.

```mermaid
flowchart TD
  B[Your brief] --> PM[Opening: project manager]
  PM --> D[1 Discovery: market researcher, business analyst]
  D --> P[2 Product: product manager, checked by product director]
  P --> X[3 Design: UX designer, software architect, QA lead,
checked by tech lead and security engineer]
  X --> A{You approve the plan}
  A --> W[4 Build: data engineer, backend developer, frontend developer,
checked by code reviewer]
  W --> I[5 Integration: DevOps engineer]
  I --> Q[6 Quality: QA, security, performance, accessibility]
  Q --> V[7 Delivery: technical writer,
then product director checks against your brief]
  V --> R[Your product in workspace/id/]
  R -. only if you want to ship .-> G{You release it} --> S[8 Release: release engineer]
  X -. findings .-> P
  Q -. findings .-> W
```

## Use it

1. Once per clone, turn on the secret-blocking commit hook: `git config core.hooksPath .githooks`
2. Open Claude Code in this folder and write what you want. For example:
   - "I have an idea for an app that helps neighbors share tools"
   - "Add CSV export to my project in ../my-app" (start with `claude --add-dir ../my-app`)
   Claude Code asks before it edits files. To let the staff work without stopping at each file, press Shift+Tab until it says it accepts edits. The company's own limits stay on.
3. After stage 3 you get the plan on one screen. Type `approve <id>`, or say what to change.
4. The product and a `start-here.md` page are in `workspace/<id>/`. To ship it, type `go <id>`.

`node scripts/company.js status` shows where every open project stands. You can close the session at any time and continue later.

**Cost:** a full project is 20 or more agent runs, and building is the longest part. Start with something small.

## The staff

| Department | People |
|---|---|
| Management | project manager |
| Product | market researcher, business analyst, product manager, product director |
| Design | UX designer, accessibility specialist |
| Engineering | software architect, tech lead, data engineer, backend developer, frontend developer, code reviewer |
| Quality | QA lead, QA engineer, performance engineer |
| Security | security engineer |
| Operations | DevOps engineer, release engineer |
| Documentation | technical writer |

What each person knows is in `.claude/agents/company/`. Edit a file to teach them something. To hire someone, see "The flow" in `CLAUDE.md`.

## What makes the flow mandatory

- Hooks, not prompts: an agent whose turn has not come cannot be started.
- Nobody reviews their own work, and nothing is built on work that has not passed its review. A reviewer sends work back with findings, up to 4 attempts, then you are asked.
- The test plan is written before the code, and the product is checked at the end against your original words.
- Only you can approve a plan or a release. If the plan changes after you approved it, you are asked again.
- Each agent writes only its own files and runs only its own commands, inside an OS sandbox that cannot change the company itself.
- Projects are git-ignored, because this repo is public.

## The ideas behind it

- [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657v2): many failures come from how the system is designed, and checking the result against the original goal raised success by 15.6%. Hence the product director at the end.
- [MetaGPT](https://arxiv.org/html/2308.00352v7): roles that hand over structured documents instead of chatting. Hence one file per task.
- [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps): agree on the test before building, and use a separate, skeptical tester on the running product. Hence the QA lead before the build and the QA engineer after it.

## The Angular line

The original pipeline is still here for Angular features that go to production: SRS, TDD implementation, AI review, staged rollout. Ask for it by name. See `.claude/skills/angular-pipeline/SKILL.md` and `designs/`.

## Tests

- `scripts/test-hooks.sh`: everything, without a model
- `node scripts/company-dry-run.js`: one brief through the company, step by step
- `node scripts/dry-run.js`: one brief through the Angular line

## Status

Both lines pass their dry runs. The next milestone is a first real run of each with live agents.
