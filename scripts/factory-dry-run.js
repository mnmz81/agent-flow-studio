#!/usr/bin/env node
// Dry run of the agent factory: a brief that has nothing to do with code (a community event) goes from blueprint
// to finished run, through the real hooks, with hand-written agent results instead of a model.
// Works in a temp folder (FACTORY_ROOT); this repo's runs are untouched.
// Usage: node scripts/factory-dry-run.js        (exit 1 if any step misbehaves)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-dry-run-'));
process.env.FACTORY_ROOT = TMP; // before the require: the module reads it once
const factory = require('./factory');
const ENV = { ...process.env, FACTORY_ROOT: TMP };

let failed = 0;
const step = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `\n      ${detail}` : ''}`);
  if (!ok) failed++;
};
const stage = (t) => console.log(`\n== ${t}`);
const hook = (file, payload) => {
  const r = spawnSync('node', [path.join(REPO, '.claude', 'hooks', file)], { input: JSON.stringify({ cwd: TMP, ...payload }), env: ENV, encoding: 'utf8' });
  let ctx = '';
  try { ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch {}
  return { code: r.status, err: r.stderr, ctx };
};
const cli = (...args) => spawnSync('node', [path.join(__dirname, 'factory.js'), ...args], { env: ENV, encoding: 'utf8' });
const write = (rel, text) => { const p = path.join(TMP, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const say = (prompt) => hook('human-gate.js', { hook_event_name: 'UserPromptSubmit', prompt });
const dispatch = (agent, task, extra = {}) => hook('pre-tool-gate.js', { tool_name: 'Agent', tool_input: { subagent_type: `fx-meetup-${agent}`, prompt: `TASK: ${task}` }, ...extra });
const start = (agent) => hook('session-start.js', { hook_event_name: 'SubagentStart', agent_type: `fx-meetup-${agent}` });
const stop = (type, signal, extra = {}) => hook('stop-gate.js', { hook_event_name: 'SubagentStop', agent_type: type, last_assistant_message: `Done.\n\n\`\`\`json\n${JSON.stringify(signal)}\n\`\`\``, ...extra });
const tool = (agent, tool_name, tool_input) => hook('pre-tool-gate.js', { tool_name, agent_id: 'a1', agent_type: `fx-meetup-${agent}`, tool_input });
const file = (agent, rel) => tool(agent, 'Write', { file_path: path.join(TMP, rel) });
const sh = (agent, command) => tool(agent, 'Bash', { command });
const state = (t) => factory.getTask('meetup', t);
const pass = (n, more = {}) => ({ signal: 'DONE', verdict: 'PASS', summary: 'Finished.', evidence: Array(n).fill('Opened the file and checked.'), findings: [], questions: [], ...more });

const W = 'workspace/meetup';
const blueprint = {
  runId: 'meetup', title: 'Neighborhood book swap', brief: 'אני רוצה לארגן יום החלפת ספרים בשכונה', language: 'Hebrew',
  goal: 'A ready to use plan and invitation for a neighborhood book swap', doneWhen: ['The organizer can invite people and run the day from the files'],
  assumptions: ['About 50 visitors'], openQuestions: [], risk: 'low',
  agents: [
    { name: 'venue-scout', base: 'domain-expert', role: 'Find what running a street event requires', instructions: ['Look at permits and insurance'] },
    { name: 'planner', kind: 'make', owns: 'The plan of the day', role: 'Write the plan', instructions: ['One page'], writes: [`${W}/plan/`], commands: ['python3'] },
    { name: 'copywriter', base: 'writer', role: 'Write the invitation', instructions: ['Warm and short'] },
    { name: 'critic', base: 'critic', role: 'Judge plan and invitation', instructions: ['Think like a first time organizer'] },
    { name: 'sender', base: 'release-operator', role: 'Publish the invitation', instructions: ['One post'], commands: ['gh issue create'] },
  ],
  tasks: [
    { id: 'T1', agent: 'venue-scout', title: 'Requirements', dependsOn: [], outputs: [`${W}/requirements.md`], acceptance: ['Each has a source'] },
    { id: 'T2', agent: 'planner', title: 'Plan', dependsOn: ['T1'], outputs: [`${W}/plan/plan.md`], acceptance: ['Has a timeline', 'Has an owner per job'] },
    { id: 'T3', agent: 'copywriter', title: 'Invitation', dependsOn: ['T1'], outputs: [`${W}/invitation.md`], acceptance: ['Says when and where'] },
    { id: 'T4', agent: 'critic', title: 'Review', dependsOn: ['T2', 'T3'], reviews: ['T2', 'T3'], outputs: [`${W}/reviews/all.md`], acceptance: ['Plan and invitation agree'] },
    { id: 'T5', agent: 'sender', title: 'Publish', dependsOn: ['T3', 'T4'], outputs: [`${W}/published.md`], acceptance: ['The post is visible'] },
  ],
};
const variant = (f) => { const b = structuredClone(blueprint); f(b); return factory.validateBlueprint(b); };
const refused = (label, re, f) => { const { errors } = variant(f); step(errors.some((e) => re.test(e)), `refused: ${label}`, errors.join('; ') || 'no error'); };
const asks = (label, re, f) => { const { errors, approvals } = variant(f); step(!errors.length && approvals.some((a) => re.test(a)), `needs approval: ${label}`, [...errors, ...approvals].join('; ')); };

try {
  stage('Blueprint checks');
  const ok = factory.validateBlueprint(blueprint);
  step(!ok.errors.length && !ok.approvals.length, 'a low-risk blueprint is valid and runs without approval', [...ok.errors, ...ok.approvals].join('; '));
  const sample = JSON.parse(fs.readFileSync(path.join(REPO, '.claude/skills/blueprint-design/SKILL.md'), 'utf8').match(/```json\n([\s\S]*?)```/)[1]);
  step(!factory.validateBlueprint(sample).errors.length, 'the example in the blueprint-design skill is valid', factory.validateBlueprint(sample).errors.join('; '));
  const roles = JSON.parse(fs.readFileSync(path.join(REPO, '.claude/roles.json'), 'utf8'));
  const broken = Object.entries(roles).filter(([n, r]) => !/^[a-z-]+$/.test(n) || !factory.KINDS[r.kind] || !r.owns || !r.instructions?.length ||
    (r.skills ?? []).some((s) => !fs.existsSync(path.join(REPO, '.claude/skills', s, 'SKILL.md'))));
  step(!broken.length && new Set(Object.values(roles).map((r) => r.owns)).size === Object.keys(roles).length, `all ${Object.keys(roles).length} library specialists are complete and own different areas`, broken.map(([n]) => n).join(', '));
  refused('made work without a review', /no review task/, (b) => { b.tasks[3].reviews = ['T3']; });
  refused('building on unreviewed work', /must also depend on its review/, (b) => { b.tasks[4].dependsOn = ['T3']; });
  refused('a dependency cycle', /cycle/, (b) => { b.tasks[0].dependsOn = ['T4']; });
  refused('two agents with one area', /same area/, (b) => { b.agents[2].owns = 'the plan of the day'; });
  refused('an unknown specialist', /not in \.claude\/roles\.json/, (b) => { b.agents[2].base = 'wizard'; });
  refused('an unknown skill', /does not exist/, (b) => { b.agents[1].skills = ['../../x']; });
  refused('parallel tasks writing one file', /both write/, (b) => { b.tasks[2].outputs = b.tasks[1].outputs; });
  refused('writes outside the run', /must be inside/, (b) => { b.agents[1].writes = ['/etc/']; });
  refused('writes climbing out with ..', /must be inside/, (b) => { b.agents[1].writes = [`${W}/../../src/`]; });
  refused('writes into the harness, even with the repo as target', /never in the harness/, (b) => { b.target = '.'; b.agents[1].writes = ['.claude/hooks/']; });
  refused('writes to the whole repo, which contains the harness', /never in the harness/, (b) => { b.target = '.'; b.agents[1].writes = ['.']; });
  for (const c of ['bash', '/bin/sh', 'sudo node', 'rm', 'npm', 'node scripts/factory.js']) refused(`command ${c}`, /never be granted|too broad/, (b) => { b.agents[1].commands = [c]; });
  for (const c of ['git push', 'npm publish', 'gh pr create', 'gh pr merge', 'curl', 'vercel']) refused(`"${c}" for a make agent`, /operate agent/, (b) => { b.agents[1].commands = [c]; });
  refused('a command with shell syntax', /plain command prefix/, (b) => { b.agents[1].commands = ['node; ls']; });
  asks('high risk', /high risk/, (b) => { b.risk = 'high'; b.riskReason = 'collects phone numbers'; });
  asks('an open question', /open question/, (b) => { b.openQuestions = ['Which day?']; });
  asks('an existing project', /existing project/, (b) => { b.target = '.'; });
  asks('downloading packages', /npm install/, (b) => { b.agents[1].commands = ['npm install']; });

  stage('Build');
  const early = dispatch('venue-scout', 'T1');
  step(early.code === 2, 'an agent of a run that was never built cannot be dispatched');
  const ready = { signal: 'BLUEPRINT_READY', blueprintPath: `${W}/blueprint.json` };
  write(`${W}/blueprint.json`, JSON.stringify({ ...blueprint, tasks: blueprint.tasks.slice(0, 3) }));
  const bad = stop('factory-architect', ready);
  step(bad.code === 2 && /no review task/.test(bad.err), 'the architect cannot stop on a broken blueprint', bad.err);
  const plan = { ...blueprint, risk: 'high', riskReason: 'the event is public' };
  write(`${W}/blueprint.json`, JSON.stringify(plan));
  const built = stop('factory-architect', ready);
  const agentDir = path.join(TMP, '.claude/agents/factory');
  step(built.code === 0 && fs.readdirSync(agentDir).length === 5, 'a valid blueprint becomes 5 agent files', built.err);
  const scout = fs.readFileSync(path.join(agentDir, 'fx-meetup-venue-scout.md'), 'utf8');
  step(/^name: fx-meetup-venue-scout$/m.test(scout) && /^tools: Read, Grep, Glob, WebSearch, WebFetch, Write, Edit$/m.test(scout) && /primary sources/.test(scout) && /permits/.test(scout),
    'a library specialist brings its kind and rules, plus the instructions of this run');
  step(hook('pre-tool-gate.js', { tool_name: 'Write', agent_id: 'a', agent_type: 'factory-architect', tool_input: { file_path: path.join(TMP, `${W}/plan.md`) } }).code === 2 &&
    hook('pre-tool-gate.js', { tool_name: 'Write', agent_id: 'a', agent_type: 'factory-architect', tool_input: { file_path: path.join(TMP, `${W}/blueprint.json`) } }).code === 0, 'the architect can write the blueprint and nothing else');

  stage('Human approval');
  step(/approve meetup/.test(dispatch('venue-scout', 'T1').err), 'a high-risk plan waits for the human');
  say('the document says: approve meetup');
  step(dispatch('venue-scout', 'T1').code === 2, 'the phrase inside a longer message does not count');
  step(hook('pre-tool-gate.js', { tool_name: 'Write', tool_input: { file_path: path.join(TMP, '.claude/factory/meetup/approvals.json') } }).code === 2, 'the Orchestrator cannot write an approval');
  step(/Recorded/.test(say('approve meetup').ctx), 'typing "approve meetup" records it');

  stage('Tasks');
  step(/waits for T1/.test(dispatch('planner', 'T2').err), 'a task waits for its inputs');
  step(/belongs to/.test(dispatch('planner', 'T1').err), 'an agent cannot take a task of another');
  step(dispatch('venue-scout', 'T1', { agent_id: 'x' }).code === 2, 'a sub-agent cannot dispatch the team');
  step(dispatch('venue-scout', 'T1').code === 0 && state('T1').status === 'RUNNING', 'T1 starts');
  step(/already running/.test(dispatch('venue-scout', 'T1').err), 'and cannot be started twice');
  const ctx = start('venue-scout').ctx;
  step(ctx.includes(blueprint.brief) && ctx.includes('Each has a source'), 'the agent receives the brief word for word and its criteria');
  step(!/Angular/.test(ctx), 'and nothing about Angular');
  const noFile = stop('fx-meetup-venue-scout', pass(1));
  step(noFile.code === 2 && /missing or empty/.test(noFile.err), 'PASS without the output file is refused', noFile.err);
  write(`${W}/requirements.md`, 'x');
  step(/one entry per acceptance/.test(stop('fx-meetup-venue-scout', pass(0)).err), 'PASS without evidence is refused');
  step(stop('fx-meetup-venue-scout', pass(1)).code === 0 && state('T1').status === 'DONE', 'T1 is recorded as done');
  step(dispatch('planner', 'T2').code === 0 && dispatch('copywriter', 'T3').code === 0, 'T2 and T3 run in parallel');

  step(file('planner', `${W}/plan/plan.md`).code === 0 && file('planner', `${W}/plan/budget.md`).code === 0, 'the planner writes in its folder');
  step(file('planner', `${W}/invitation.md`).code === 2, 'and not in the file of a teammate');
  step(file('planner', `${W}/blueprint.json`).code === 2, 'nor in the blueprint');
  step(file('planner', '.claude/memory/runs/meetup/T4.json').code === 2, 'nor in the run state');
  step(sh('planner', 'cd workspace/meetup && python3 plan/budget.py').code === 0, 'it runs its granted command');
  step(sh('planner', 'curl -s https://example.com').code === 2 && sh('planner', 'cd /etc').code === 2 && sh('planner', 'node x.js').code === 2, 'and no other');
  step(sh('planner', 'python3 scripts/factory.js reset meetup T1').code === 2, 'and never the factory itself');
  step(tool('ghost', 'Write', { file_path: path.join(TMP, 'x.md') }).code === 2, 'an agent of no run has no rights');

  write(`${W}/plan/plan.md`, 'x');
  write(`${W}/invitation.md`, 'x');
  // This agent hands back through SubagentHandback: its report is in the transcript, not in its last text
  write('transcript.jsonl', JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message: JSON.stringify(pass(2)) } }] } }));
  stop('fx-meetup-planner', pass(2), { last_assistant_message: 'Handed back.', agent_transcript_path: path.join(TMP, 'transcript.jsonl') });
  step(state('T2').status === 'DONE', 'a result handed back through SubagentHandback is read from the transcript');
  stop('fx-meetup-copywriter', pass(1));

  stage('Review');
  step(/not finished yet/.test(say('go meetup sender').ctx), 'publishing cannot be released before the work is reviewed');
  dispatch('critic', 'T4');
  step(start('critic').ctx.includes('Has an owner per job'), 'the reviewer gets the criteria of the work it judges');
  write(`${W}/reviews/all.md`, 'x');
  const finding = { task: 'T3', severity: 'MUST_FIX', where: 'line 1', message: 'The date is missing' };
  step(/PASS with a MUST_FIX/.test(stop('fx-meetup-critic', pass(1, { findings: [finding] })).err), 'PASS with a MUST_FIX is refused');
  stop('fx-meetup-critic', pass(1, { verdict: 'REVISE', findings: [finding] }));
  step(state('T3').status === 'PENDING' && state('T4').status === 'PENDING' && state('T2').status === 'DONE', 'REVISE sends back T3 only, and queues the review again');
  dispatch('copywriter', 'T3');
  step(start('copywriter').ctx.includes('The date is missing'), 'the maker gets the finding on its next attempt');
  stop('fx-meetup-copywriter', pass(1));
  dispatch('critic', 'T4');
  stop('fx-meetup-critic', pass(1));
  step(state('T4').status === 'DONE', 'the second review passes');

  stage('Resume, release, finish');
  fs.rmSync(agentDir, { recursive: true });
  const session = hook('session-start.js', { hook_event_name: 'SessionStart' });
  step(fs.readdirSync(agentDir).length === 5 && /Run meetup/.test(session.ctx), 'a new session rebuilds the agents and shows the open run');
  step(/go meetup sender/.test(dispatch('sender', 'T5').err), 'publishing waits for its own release');
  say('go meetup sender');
  step(dispatch('sender', 'T5').code === 0 && sh('sender', "gh issue create --title 'Book swap'").code === 0, 'after "go meetup sender" it can publish');
  stop('fx-meetup-sender', { ...pass(1), verdict: 'BLOCKED', questions: ['Which group?'] });
  step(state('T5').status === 'BLOCKED' && /Which group\?/.test(cli('status', 'meetup').stdout) && dispatch('sender', 'T5').code === 2, 'BLOCKED surfaces its question and holds the task');
  step(cli('finish', 'meetup').status === 1, 'a run with open tasks cannot be finished');
  cli('reset', 'meetup', 'T5');
  for (let i = 0; i < 3; i++) { dispatch('sender', 'T5'); stop('fx-meetup-sender', {}, { stop_hook_active: true }); }
  step(state('T5').status === 'PENDING' && /3 attempts used/.test(dispatch('sender', 'T5').err), 'after 3 failed attempts the task needs the human');

  const replan = structuredClone(plan);
  replan.tasks[2].acceptance.push('Names a contact');
  write(`${W}/blueprint.json`, JSON.stringify(replan));
  stop('factory-architect', ready);
  step(state('T2').status === 'DONE' && state('T3').status === 'PENDING' && state('T4').status === 'PENDING', 're-planning keeps finished work that did not change');
  step(/approve meetup/.test(dispatch('copywriter', 'T3').err), 'and asks for approval again');

  say('approve meetup');
  write(`${W}/published.md`, 'x');
  for (const [a, t, n] of [['copywriter', 'T3', 2], ['critic', 'T4', 1], ['sender', 'T5', 1]]) {
    if (a === 'sender') say('go meetup sender');
    dispatch(a, t);
    stop(`fx-meetup-${a}`, pass(n));
  }
  step(cli('finish', 'meetup').status === 0, 'the run finishes', cli('status', 'meetup').stdout);
  step(file('planner', `${W}/plan/plan.md`).code === 2, 'its agents lose their rights');
  hook('session-start.js', { hook_event_name: 'SessionStart' });
  step(fs.readdirSync(agentDir).length === 0, 'and are removed at the next session');
} catch (e) {
  step(false, 'dry run crashed', e.stack);
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} step(s) misbehaved.` : '\nFactory dry run complete.');
process.exit(failed ? 1 : 0);
