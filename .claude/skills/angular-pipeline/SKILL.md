---
name: angular-pipeline
description: "Orchestrator only. The fixed production line for Angular features in this repo: SRS, TDD implementation, AI review, staged rollout, with its gates. Use when the human wants an Angular feature taken all the way to production traffic."
---

# Angular pipeline

Four fixed agents take one Angular feature from brief to 100% of production traffic. State goes to `.claude/memory/working-memory.json` (see `signal-commit`), gates are decided with `gate-evaluation`.

**Target stack:** Angular 17+ (standalone components, signals), TypeScript strict, Jest + Angular Testing Library + Playwright (E2E), GitHub Actions (CI/CD), ESLint + Prettier, Storybook, Compodoc.

## Stage Protocol

### Phase 0 — SRS Generation
1. Dispatch **SRS Agent** (`srs-agent`) with feature brief + LTM slice
2. **Gate 0-1 (Auto QA)**: `node scripts/validate-srs.js <srsPath>` — SRS schema + AC ↔ story traceability
   - On FAIL: re-dispatch `srs-agent` with the validator errors. A second FAIL on the same gate → escalate (`escalation-brief`).
3. **Gate 0-2 (Human)**: Developer reviews SRS, resolves open questions → lock SRS
4. Commit SRS, promote ADRs to LTM, clear working memory for Phase 1

### Phase 1 — Development

**Stage 1 — Implementation (TDD)**
1. Dispatch **Implementation Agent** (`implementation-agent`) with locked SRS + LTM slice
2. Agent does TDD per AC: failing test → green code → refactor
3. On completion: agent opens PR, emits `DONE` signal
4. Write signal to working-memory

**Stage 2 — AI Review + CI**
1. CI runs deterministically (GitHub Actions) — no LLM
2. Dispatch **AI Review Agent** (`ai-review-agent`) with git diff + SRS
3. Agent posts findings, writes PR description + CHANGELOG
4. **Gate 1-Review**: CI green AND AI review `APPROVED`
   - On `CHANGES_REQUESTED` (or red CI): re-dispatch `implementation-agent` on the same branch with the MUST_FIX findings / failing checks, then re-run Stage 2. A second `CHANGES_REQUESTED` on the same PR → escalate (`escalation-brief`).
5. If `risk:high` in riskTags → **Gate 1-Human**: force human checkpoint

**Stage 3 — DevOps**
1. Dispatch **DevOps Agent** (`devops-agent`) Phase A — pre-deploy checklist
2. Agent emits `READY` signal → STOP
3. **Gate 1-GoNoGo (Human)**: explicit human authorization (MANDATORY, never skipped). On "go", record it: `node scripts/update-working-memory.js '{"stage3":{"goNoGo":"APPROVED"}}'` — the gate blocks `gh pr merge` and `gh workflow run` until then
4. Dispatch DevOps Agent Phase B — gradual rollout (0% → 5% → 25% → 100%)
5. **Gate 1-Health**: metrics clean at each step, auto-rollback on breach

### Post-Ship — Learning Loop (sequential)
1. Retrospective — SRS intent vs shipped reality (every feature)
2. Pattern Extraction — recurring findings → named LTM rules (after 3–5 features)
3. SRS Schema Evolution — human-approved structural changes (when stable)
4. Agent Scoring — deferred until 20+ features

## Rules of this line

1. **Green-retry cap**: Implementation Agent gets 3 attempts per failing test → escalate to human
2. **Risk tags drive routing**: `risk:high` forces Gate 1-Human checkpoint
3. **Human go/no-go is mandatory** before ANY production traffic

## Agents

In each prompt give the feature brief or SRS path and the relevant working-memory fields. The LTM slice is injected by the SubagentStart hook.

| Agent | `subagent_type` | Definition | When |
|-------|-----------------|------------|------|
| SRS Agent | `srs-agent` | `.claude/agents/srs-agent.md` | Phase 0: feature brief → SRS |
| Implementation Agent | `implementation-agent` | `.claude/agents/implementation-agent.md` | Stage 1: SRS → code + tests + PR |
| AI Review Agent | `ai-review-agent` | `.claude/agents/ai-review-agent.md` | Stage 2: PR → review + docs |
| DevOps Agent | `devops-agent` | `.claude/agents/devops-agent.md` | Stage 3: PR → deploy + rollout |

## Gates

| Gate | Type | Conditions |
|------|------|------------|
| Gate 0-1 | Auto | SRS schema valid, all ACs traceable |
| Gate 0-2 | Human | Developer approves SRS |
| Gate 1-Review | Auto | CI green + AI review APPROVED |
| Gate 1-Human | Human | Forced when `risk:high` present |
| Gate 1-GoNoGo | Human | Explicit authorization for production traffic |
| Gate 1-Health | Auto | Metrics clean at each rollout step |
