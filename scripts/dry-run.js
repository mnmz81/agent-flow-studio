#!/usr/bin/env node
// Dry run: walk one feature brief (scripts/dry-run/brief.md) through every stage, gate and signal check of
// the pipeline, with hand-written agent signals instead of a model and no Angular app.
// It drives the real hooks and validators on a throwaway copy of working memory and LTM, so it proves the
// wiring (signals, gates, hooks, memory) before the first real feature. The repo's memory files are untouched.
// Usage: node scripts/dry-run.js        (exit 1 if any step does not behave as the pipeline expects)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validateSignal } = require('./validate-signal');
const { validateSrs } = require('./validate-srs');

const REPO = path.join(__dirname, '..');
const HOOKS = path.join(REPO, '.claude', 'hooks');
const MEM = path.join(REPO, '.claude', 'memory');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-run-'));
const WM = path.join(tmp, 'working-memory.json');
const LTM = path.join(tmp, 'long-term-memory.json');
const ROOT = path.join(tmp, 'app'); // stands in for the project root the agents work in
const SRS = 'docs/srs/feat-dryrun.md';
const ENV = { ...process.env, WM_PATH: WM, LTM_PATH: LTM };

let failed = 0;
const step = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `\n      ${detail}` : ''}`);
  if (!ok) failed++;
};
const stage = (title) => console.log(`\n== ${title}`);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const write = (rel, text) => { const p = path.join(ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

// The Orchestrator's own write path: scripts/update-working-memory.js (pointed at the temp copy)
const orchestrator = (patch, ltm = false) => {
  const r = spawnSync('node', [path.join(__dirname, 'update-working-memory.js'), ...(ltm ? ['--ltm'] : []), JSON.stringify(patch)], { env: ENV, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`update-working-memory failed: ${r.stderr}`);
};
const hook = (file, payload) => {
  const r = spawnSync('node', [path.join(HOOKS, file)], { input: JSON.stringify(payload), env: ENV, encoding: 'utf8', timeout: 60_000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const msg = (signal) => `Done.\n\n\`\`\`json\n${JSON.stringify(signal, null, 2)}\n\`\`\``;
const check = (agent, signal) => validateSignal(agent, msg(signal), { root: ROOT, wm: readJson(WM), ltm: readJson(LTM) });
const stop = (agent, signal) => hook('stop-gate.js', { hook_event_name: 'SubagentStop', agent_type: agent, cwd: ROOT, last_assistant_message: msg(signal) });
const tool = (agent, tool_name, tool_input) => hook('pre-tool-gate.js', { tool_name, agent_id: 'dry-run', agent_type: agent, tool_input });
const sliceFor = (agent) => {
  const r = hook('session-start.js', agent ? { hook_event_name: 'SubagentStart', agent_type: agent } : { hook_event_name: 'SessionStart' });
  try { return JSON.parse(r.out).hookSpecificOutput?.additionalContext ?? ''; } catch { return ''; }
};

try {
  fs.copyFileSync(path.join(MEM, 'working-memory.json'), WM);
  fs.copyFileSync(path.join(MEM, 'long-term-memory.json'), LTM);
  const coverageThreshold = readJson(LTM).projectMeta?.coverageThreshold ?? 80;
  console.log(`Dry run on ${tmp}\nBrief: scripts/dry-run/brief.md`);

  stage('Phase 0 — SRS');
  step(sliceFor(null).includes('Long-term Memory'), 'SessionStart injects the LTM slice into the Orchestrator');
  orchestrator({ featureId: 'feat-dryrun', phase: 'phase0', currentStage: 'srs', featureKeywords: ['newsletter', 'forms'], phase0: { status: 'IN_PROGRESS' } });
  step(sliceFor('srs-agent').includes('for srs-agent'), 'SubagentStart injects the srs-agent slice');

  write('docs/srs/feat-dryrun-bad.md', '# SRS\n\n## featureOverview\n\nTBD\n');
  const bad = stop('srs-agent', { signal: 'SRS_READY', srsPath: 'docs/srs/feat-dryrun-bad.md', riskTags: [] });
  step(bad.code === 2 && /missing section/.test(bad.err), 'Gate 0-1 FAIL: stop-gate keeps the SRS agent running on an incomplete SRS', bad.err);

  write(SRS, fs.readFileSync(path.join(__dirname, 'dry-run', 'feat-dryrun.md'), 'utf8'));
  const srsResult = validateSrs(fs.readFileSync(path.join(ROOT, SRS), 'utf8'));
  step(!srsResult.errors.length && !srsResult.warnings.length, 'Gate 0-1 PASS: validate-srs accepts the fixture SRS with no errors or warnings', [...srsResult.errors, ...srsResult.warnings].join('; '));
  const srsSignal = { signal: 'SRS_READY', srsPath: SRS, riskTags: ['risk:low'] };
  const good = stop('srs-agent', srsSignal);
  step(good.code === 0, 'stop-gate lets the SRS agent end with a valid SRS_READY', good.err);
  orchestrator({ srsPath: SRS, riskTags: srsSignal.riskTags, phase0: { status: 'SRS_READY' } });

  // Gate 0-2 is the developer's "approved" in chat; the dry run records it as the Orchestrator would
  orchestrator({ phase0: { status: 'LOCKED' }, humanGate: 'APPROVED', phase: 'phase1', currentStage: 'stage1' });
  step(readJson(WM).phase0.status === 'LOCKED', 'Gate 0-2 (human): SRS locked in working memory');

  stage('Stage 1 — Implementation');
  const memWrite = tool('implementation-agent', 'Write', { file_path: path.join(MEM, 'working-memory.json') });
  step(memWrite.code === 2, 'sub-agent cannot write working memory (only the Orchestrator can)', memWrite.err);
  write('src/app/newsletter-signup/newsletter-signup.component.spec.ts',
    "// AC-01: successful signup\nit('posts the address', () => {});\n// AC-02: invalid address\nit('blocks invalid input', () => {});\n");
  const pass = { signal: 'DONE', verdict: 'PASS', prUrl: 'https://github.com/example/app/pull/1', coveragePercent: 91, greenRetries: 1, srsDeviations: [] };
  const missing = check('implementation-agent', pass);
  step(missing.some((e) => e.startsWith('AC-03')), 'traceability: PASS is refused while AC-03 has no test', missing.join('; '));
  write('src/app/newsletter-signup/newsletter-signup.errors.spec.ts', "// AC-03: server rejects\nit('shows the server error', () => {});\n");
  const lowCov = check('implementation-agent', { ...pass, coveragePercent: coverageThreshold - 1 });
  step(lowCov.some((e) => /coveragePercent/.test(e)), `coverage below ${coverageThreshold}% is refused`, lowCov.join('; '));
  const highDev = check('implementation-agent', { ...pass, srsDeviations: [{ type: 'SRS_DEVIATION', criterionId: 'AC-03', reason: 'API returns 400, not 422', impact: 'HIGH' }] });
  step(highDev.some((e) => /HIGH deviation/.test(e)), 'a HIGH SRS deviation forces ESCALATE', highDev.join('; '));
  const implStop = stop('implementation-agent', pass);
  step(implStop.code === 0, 'stop-gate lets the Implementation agent end with a valid DONE/PASS', implStop.err);

  orchestrator({ stage1: { greenRetries: 4 } });
  const capped = tool('implementation-agent', 'Write', { file_path: path.join(REPO, 'src/app/x.ts') }) // the gate scopes writes to the repo's src/;
  step(capped.code === 2 && /green-retry cap/.test(capped.err), 'green-retry cap (>3) blocks further edits → escalate', capped.err);
  orchestrator({ stage1: { status: 'DONE', verdict: 'PASS', prUrl: pass.prUrl, coveragePercent: pass.coveragePercent, greenRetries: 1 }, currentStage: 'stage2' });

  stage('Stage 2 — CI + AI Review');
  const finding = { file: 'src/app/newsletter-signup/newsletter-signup.component.ts', line: 42, severity: 'MUST_FIX', message: 'subscribe() without takeUntilDestroyed' };
  step(check('ai-review-agent', { signal: 'DONE', verdict: 'APPROVED', findings: [finding], prGlossWritten: true }).length > 0,
    'APPROVED with a MUST_FIX finding is refused');
  const changes = check('ai-review-agent', { signal: 'DONE', verdict: 'CHANGES_REQUESTED', findings: [finding], prGlossWritten: true });
  step(!changes.length, 'CHANGES_REQUESTED is a valid signal → Orchestrator re-dispatches implementation-agent (round 1 of 2)', changes.join('; '));
  orchestrator({ stage2: { ci: 'PASS', aiReview: 'CHANGES_REQUESTED', reviewRounds: 1 } });
  const approved = { signal: 'DONE', verdict: 'APPROVED', findings: [{ ...finding, severity: 'NIT', message: 'name the output signal' }], prGlossWritten: true };
  const revStop = stop('ai-review-agent', approved);
  step(revStop.code === 0, 'after the fix round: APPROVED review ends cleanly', revStop.err);
  orchestrator({ stage2: { ci: 'PASS', aiReview: 'APPROVED' }, currentStage: 'stage3' });
  const w2 = readJson(WM);
  step(w2.stage1.verdict === 'PASS' && w2.stage2.ci === 'PASS' && w2.stage2.aiReview === 'APPROVED' && !w2.riskTags.includes('risk:high'),
    'Gate 1-Review PASS (CI green + APPROVED); no risk:high, so Gate 1-Human is not forced');

  stage('Stage 3 — DevOps');
  const checklist = { ci: 'PASS', env: 'PASS', migrations: 'PASS', rollback: 'PASS', featureFlag: 'PASS' };
  step(check('devops-agent', { signal: 'DONE', phase: 'A', verdict: 'READY', checklist: { ...checklist, env: 'FAIL' } }).length > 0,
    'Phase A: READY with a failing checklist item is refused');
  const ready = stop('devops-agent', { signal: 'DONE', phase: 'A', verdict: 'READY', checklist });
  step(ready.code === 0, 'Phase A: READY with all five items PASS ends cleanly', ready.err);
  orchestrator({ stage3: { status: 'READY', verdict: 'READY' } });
  const early = tool('devops-agent', 'Bash', { command: 'gh pr merge 1 --squash' });
  step(early.code === 2 && /go\/no-go/.test(early.err), 'before the human go: gh pr merge is blocked', early.err);
  // Gate 1-GoNoGo is the developer's "go" in chat; the dry run records it as the Orchestrator would
  orchestrator({ stage3: { goNoGo: 'APPROVED' } });
  const merge = tool('devops-agent', 'Bash', { command: 'gh pr merge 1 --squash' });
  step(merge.code === 0, 'after the human go: gh pr merge is allowed', merge.err);
  step(check('devops-agent', { signal: 'DONE', phase: 'B', verdict: 'DEGRADED', rolloutPercent: 5 }).some((e) => /incidentUrl/.test(e)),
    'Phase B: DEGRADED without an incident issue is refused');
  const healthy = stop('devops-agent', { signal: 'DONE', phase: 'B', verdict: 'HEALTHY', rolloutPercent: 100 });
  step(healthy.code === 0, 'Phase B: HEALTHY at 100% ends cleanly', healthy.err);
  orchestrator({ stage3: { status: 'DONE', verdict: 'HEALTHY', rolloutPercent: 100 } });

  stage('Post-ship — learning loop');
  const patterns = readJson(LTM).patterns ?? [];
  orchestrator({ patterns: [...patterns, { id: 'PAT-DRYRUN-1', agents: ['implementation-agent'], tags: ['forms'],
    rule: 'Subscriptions in components use takeUntilDestroyed (from the dry-run review finding)' }] }, true);
  step(sliceFor('implementation-agent').includes('PAT-DRYRUN-1'), 'retrospective pattern reaches the next implementation-agent slice');
  step(!sliceFor('srs-agent').includes('PAT-DRYRUN-1'), 'and stays out of agents it is not scoped to');
  step(readJson(path.join(MEM, 'long-term-memory.json')).patterns?.every((p) => p.id !== 'PAT-DRYRUN-1') ?? true,
    "the repo's own memory files were not touched");
} catch (e) {
  step(false, 'dry run crashed', e.stack);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} step(s) did not behave as the pipeline expects.` : '\nDry run complete: every stage, gate and signal behaved as expected.');
process.exit(failed ? 1 : 0);
