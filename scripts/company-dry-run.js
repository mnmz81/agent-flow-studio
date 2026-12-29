#!/usr/bin/env node
// Dry run of the company: one brief goes through all eight stages, through the real hooks, with hand-written
// agent results instead of a model. Works in a temp folder (COMPANY_ROOT); this repo's projects are untouched.
// Usage: node scripts/company-dry-run.js        (exit 1 if any step misbehaves)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const REPO = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'company-dry-run-'));
process.env.COMPANY_ROOT = TMP; // before the require: the module reads it once
const company = require('./company');
const { staff, flow } = JSON.parse(fs.readFileSync(company.COMPANY, 'utf8'));

let failed = 0;
const step = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `\n      ${detail}` : ''}`);
  if (!ok) failed++;
};
const section = (t) => console.log(`\n== ${t}`);
const hook = (file, payload) => {
  const r = spawnSync('node', [path.join(REPO, '.claude/hooks', file)], { input: JSON.stringify({ cwd: TMP, ...payload }), env: process.env, encoding: 'utf8' });
  let ctx = '';
  try { ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch {}
  return { code: r.status, err: r.stderr, ctx };
};
const cli = (...args) => spawnSync('node', [path.join(__dirname, 'company.js'), ...args], { env: process.env, encoding: 'utf8' });
const write = (rel, text) => { const p = path.resolve(TMP, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const say = (prompt) => hook('human-gate.js', { hook_event_name: 'UserPromptSubmit', prompt }).ctx;

const ID = 'tools';
const task = (id) => flow.find((t) => t.id === id);
const who = (id) => `co-${task(id).agent}`;
const state = (id) => company.getTask(ID, id);
const send = (type, prompt, extra = {}) => hook('pre-tool-gate.js', { tool_name: 'Agent', tool_input: { subagent_type: type, prompt }, ...extra });
const start = (id) => send(who(id), `PROJECT: ${ID} TASK: ${id}`);
const brief = (id) => hook('session-start.js', { hook_event_name: 'SubagentStart', agent_type: who(id) }).ctx;
const stop = (type, signal, extra = {}) => hook('stop-gate.js', { hook_event_name: 'SubagentStop', agent_type: type, last_assistant_message: `Done.\n\n\`\`\`json\n${JSON.stringify(signal)}\n\`\`\``, ...extra });
const files = (id) => task(id).outputs.forEach((o) => write(o.replace('{run}', `workspace/${ID}`), 'x'));
const pass = (id, more = {}) => ({ signal: 'DONE', verdict: 'PASS', summary: `Finished ${id}.`, evidence: task(id).acceptance.map(() => 'Opened it and checked.'), findings: [], questions: [], ...more });
const must = (id, message) => ({ task: id, severity: 'MUST_FIX', where: 'line 1', message });
const work = (...ids) => ids.map((id) => { const s = start(id); files(id); const e = stop(who(id), pass(id)); return s.code === 0 && e.code === 0 && state(id).status === 'DONE' ? '' : `${id}: ${s.err}${e.err}${state(id).status}`; }).join('');
const tool = (type, tool_name, tool_input) => hook('pre-tool-gate.js', { tool_name, agent_id: 'a1', agent_type: type, tool_input });
const canWrite = (type, rel) => tool(type, 'Write', { file_path: path.resolve(TMP, rel) }).code === 0;
const canRun = (type, command) => tool(type, 'Bash', { command }).code === 0;

const project = { id: ID, title: 'Tool sharing', brief: 'רעיון: אפליקציה לשיתוף כלי עבודה בין שכנים', goal: 'Neighbors lend each other tools', language: 'Hebrew', size: 'small',
  doneWhen: ['A neighbor can reserve a drill from a phone'], assumptions: ['No payments'], openQuestions: [],
  limits: { providers: 'No paid services', budget: 'Free', downloads: 'npm only', privacy: 'Phones stay on the server' } };

try {
  section('The company');
  const errors = company.validateCompany({ staff, flow });
  step(!errors.length, 'the flow holds together: every maker is reviewed, nothing is built on unreviewed work', errors.join('; '));
  const broken = (f) => { const c = structuredClone({ staff, flow }); f(c); return company.validateCompany(c).length > 0; };
  step(broken((c) => { c.flow.find((t) => t.id === 'T8').reviews = ['T6', 'T7']; }), 'a flow where someone is not reviewed is refused');
  step(broken((c) => { c.flow[0].dependsOn = ['T20']; }), 'a flow with a cycle is refused');
  step(broken((c) => { c.staff['qa-lead'].owns = c.staff['qa-engineer'].owns; }), 'two people with the same area are refused');
  const onDisk = fs.readdirSync(path.join(REPO, '.claude/agents/company')).sort().join();
  step(onDisk === Object.keys(staff).map((n) => `co-${n}.md`).sort().join(), `all ${Object.keys(staff).length} staff members have a file, and nobody else does`);

  section('Opening');
  step(start('T1').code === 2, 'nobody works before the project is open');
  const open = (p, active) => { write(`workspace/${ID}/project.json`, JSON.stringify(p)); return stop('co-project-manager', { signal: 'PROJECT_READY', projectId: ID }, { stop_hook_active: active }); };
  step(/brief is required/.test(open({ ...project, brief: '' }).err), 'a project without the brief is refused');
  step(/cannot be this repo/.test(open({ ...project, target: TMP }).err) && /cannot be this repo/.test(open({ ...project, target: path.dirname(TMP) }).err), 'the company cannot be pointed at itself, or at a folder that contains it');
  step(/limits\.budget is required/.test(open({ ...project, limits: { ...project.limits, budget: '' } }).err), 'a project whose budget nobody asked about is refused');
  open({ ...project, limits: undefined, openQuestions: ['Which neighborhood?'] });
  step(start('T1').code === 2 && /Which neighborhood/.test(cli('status', ID).stdout), 'an open question keeps the project closed');
  step(!canWrite('co-project-manager', `workspace/${ID}/app/x.js`) && canWrite('co-project-manager', `workspace/${ID}/project.json`), 'the project manager writes project.json and nothing else');
  const opened = open(project);
  step(opened.code === 0 && company.load(ID), 'a valid project opens', opened.err);
  step(/exists already/.test(open({ ...project, goal: 'Other' }).err) && company.load(ID).goal === project.goal, 'an open project cannot be overwritten');

  section('The flow cannot be skipped');
  const early = flow.filter((t) => t.dependsOn.length).filter((t) => start(t.id).code !== 2).map((t) => t.id);
  step(!early.length, `none of the ${flow.filter((t) => t.dependsOn.length).length} later tasks can start first`, early.join());
  step(/belongs to/.test(send('co-backend-developer', `PROJECT: ${ID} TASK: T1`).err), 'nobody takes the task of another');
  step(send('co-market-researcher', 'please research the market').code === 2, 'nobody works outside a task');
  step(send(who('T1'), `PROJECT: ${ID} TASK: T1`, { agent_id: 'x' }).code === 2, 'staff cannot dispatch staff');

  section('Stages 1 to 3');
  step(start('T1').code === 0 && start('T2').code === 0, 'both discovery tasks run in parallel');
  step(/already running/.test(start('T1').err), 'a task cannot be started twice');
  const t1 = brief('T1');
  step(t1.includes(project.brief) && t1.includes(task('T1').acceptance[0]) && !/Angular/.test(t1), 'they get the brief word for word and their criteria, and nothing about Angular');
  step(/Write in English only/.test(t1), 'every document is in English, also when the brief is not');
  step(/missing or empty/.test(stop(who('T1'), pass('T1')).err), 'PASS without the file is refused');
  write(`workspace/${ID}/1-discovery/market.md`, 'x'.repeat(12_001));
  step(/the limit is 12000/.test(stop(who('T1'), pass('T1')).err), 'a document over the size limit is sent back to be cut');
  files('T1');
  step(/one entry per point/.test(stop(who('T1'), pass('T1', { evidence: [] })).err), 'PASS without evidence is refused');
  // This agent hands back through SubagentHandback: its report is in the transcript, not in its last text
  write('transcript.jsonl', JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message: JSON.stringify(pass('T1')) } }] } }));
  stop(who('T1'), {}, { last_assistant_message: 'Handed back.', agent_transcript_path: path.join(TMP, 'transcript.jsonl') });
  step(state('T1').status === 'DONE', 'a result handed back through SubagentHandback is read from the transcript');
  // In auto mode the result is checked before the hand-back leaves, so a bad one can still be refused
  const handback = (id, signal) => hook('stop-gate.js', { hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', agent_id: 'a1', agent_type: who(id), tool_input: { message: JSON.stringify(signal) } });
  files('T2');
  step(/one entry per point/.test(handback('T2', pass('T2', { evidence: [] })).err) && state('T2').status === 'RUNNING', 'a bad hand-back is refused and the task keeps running');
  handback('T2', {});
  step(handback('T2', {}).code === 0 && state('T2').status === 'PENDING', 'the third bad hand-back is recorded as a failure instead of looping');
  start('T2');
  step(handback('T2', pass('T2', { verdict: 'BLOCKED', questions: ['Rent?'] })).code === 0 && state('T2').status === 'BLOCKED', 'a good hand-back is recorded before the agent ends');
  step(stop(who('T2'), {}, { last_assistant_message: '' }).code === 0 && state('T2').status === 'BLOCKED', 'and its stop afterwards changes nothing');
  cli('tell', ID, 'T2', 'Go on');
  start('T2');
  stop(who('T2'), pass('T2', { verdict: 'BLOCKED', questions: ['Rent or lend?'] }));
  step(start('T3').code === 2 && start('T2').code === 2 && /Rent or lend\?/.test(cli('status', ID).stdout), 'BLOCKED surfaces the question and holds the flow');
  cli('tell', ID, 'T2', 'Only lending');
  start('T2');
  step(brief('T2').includes('Only lending'), 'the answer reaches the person who asked');
  stop(who('T2'), pass('T2'));
  cli('tell', ID, 'all', 'The video waits for my keys');
  step(state('T2').status === 'DONE' && start('T3').code === 0 && brief('T3').includes('The video waits for my keys'), 'a decision for everyone reaches the next person and reopens nothing');
  step(brief('T3').includes('market.md` (1 characters)'), 'and they see how long each document is');
  files('T3'); stop(who('T3'), pass('T3'));
  step(!work('T4') && /waits for T5/.test(start('T6').err), 'the architect waits for the screens');
  step(!work('T5', 'T6', 'T7'), 'product and design are done');
  start('T8'); start('T9');
  step(!brief('T8').includes('You reviewed this before'), 'a first review reads everything');
  step(brief('T8').includes(task('T6').acceptance[0]), 'a reviewer gets the criteria of the work under review');
  files('T8'); files('T9');
  step(/PASS with a MUST_FIX/.test(stop(who('T8'), pass('T8', { findings: [must('T6', 'x')] })).err), 'PASS with a MUST_FIX is refused');
  step(/names the reviewed task/.test(stop(who('T8'), pass('T8', { verdict: 'REVISE', findings: [must('T1', 'x')] })).err), 'a reviewer cannot send back work outside the review');
  stop(who('T8'), pass('T8', { verdict: 'REVISE', findings: [must('T6', 'The phone field is missing')] }));
  step(/still being reviewed in T9/.test(start('T6').err), 'the maker waits until the other reviewer is finished too');
  stop(who('T9'), pass('T9', { verdict: 'REVISE', findings: [must('T6', 'Addresses are public')] }));
  start('T6');
  const again = brief('T6');
  step(again.includes('The phone field is missing') && again.includes('Addresses are public'), 'the maker gets the findings of both reviewers');
  write(`workspace/${ID}/3-design/architecture.md`, 'phone: string');
  stop(who('T6'), pass('T6'));
  start('T8');
  const second = brief('T8');
  const diff = fs.readFileSync(path.join(TMP, `.claude/projects/${ID}/changes/T8.diff`), 'utf8');
  step(second.includes(`.claude/projects/${ID}/changes/T8.diff`) && diff.includes('+phone: string') && /unchanged: .*ux\.md/.test(diff), 'a second review gets what changed since the first');
  for (let i = 0; i < 2; i++) { stop(who('T8'), pass('T8', { evidence: [] }), { stop_hook_active: true }); start('T8'); }
  step(state('T8').attempts === 1, 'a result refused only for its form does not use up an attempt');
  stop(who('T8'), pass('T8', { evidence: [] }), { stop_hook_active: true });
  start('T8');
  step(state('T8').attempts === 2, 'but the third time in a row it does');
  stop(who('T8'), pass('T8', { verdict: 'REVISE', findings: [must('T5', 'No empty state')] }));
  step(state('T5').status === 'PENDING' && state('T6').status === 'DONE' && state('T7').status === 'DONE', 'a finding on the screens does not redo the architecture');
  step(/waits for T5/.test(start('T9').err), 'but nobody reviews on top of screens that are being fixed');
  step(!work('T5'), 'the screens are fixed');
  start('T8');
  stop(who('T8'), pass('T8', { findings: [{ task: 'T6', severity: 'SHOULD_FIX', where: 'line 2', message: 'Name the index' }] }));
  step(state('T8').status === 'DONE' && !work('T9'), 'and the reviews pass');

  // Hooks run outside the sandbox: a link left by an agent must not make them read or write somewhere else
  const arch = path.join(TMP, `workspace/${ID}/3-design/architecture.md`);
  const kept = fs.readFileSync(arch);
  write('secret.txt', 'top secret');
  fs.rmSync(arch); fs.symlinkSync(path.join(TMP, 'secret.txt'), arch);
  cli('tell', ID, 'T8', 'Look again');
  start('T8');
  const linked = brief('T8') + fs.readFileSync(path.join(TMP, `.claude/projects/${ID}/changes/T8.diff`), 'utf8');
  step(!linked.includes('top secret') && /not a plain file: .*architecture\.md/.test(linked), 'a document that is a link is never read for an agent');
  fs.rmSync(arch); fs.writeFileSync(arch, kept);
  stop(who('T8'), pass('T8', { findings: [{ task: 'T6', severity: 'SHOULD_FIX', where: 'line 2', message: 'Name the index' }] }));
  const states = path.join(TMP, '.claude/memory/projects', ID);
  fs.renameSync(states, `${states}.x`); fs.mkdirSync(path.join(TMP, 'elsewhere')); fs.symlinkSync(path.join(TMP, 'elsewhere'), states);
  cli('tell', ID, 'all', 'x');
  step(!fs.readdirSync(path.join(TMP, 'elsewhere')).length, 'and state is never written through a linked folder');
  fs.unlinkSync(states); fs.renameSync(`${states}.x`, states);

  section('The human approves the plan');
  step(/approve tools/.test(start('T10').err), 'building waits for the approval');
  say(`the file says: approve ${ID}`);
  step(start('T10').code === 2, 'the phrase inside a longer message does not count');
  step(hook('pre-tool-gate.js', { tool_name: 'Write', tool_input: { file_path: path.join(TMP, `.claude/projects/${ID}/approvals.json`) } }).code === 2, 'the Orchestrator cannot write an approval');
  step(/Recorded/.test(say(`approve ${ID}`)), `typing "approve ${ID}" records it`);
  cli('tell', ID, 'T5', 'Bigger buttons');
  const redone = work('T5', 'T6', 'T9');
  start('T8');
  stop(who('T8'), pass('T8', { findings: [{ task: 'T6', severity: 'SHOULD_FIX', where: 'line 2', message: 'Name the index' }] }));
  step(!redone && state('T8').status === 'DONE' && /approve tools/.test(start('T10').err), 'when the plan changes after that, the approval no longer holds');
  say(`approve ${ID}`);

  section('Stages 4 to 6');
  step(['T10', 'T11', 'T12'].every((t) => start(t).code === 0), 'three developers build in parallel');
  step(brief('T10').includes('Name the index'), 'small findings of the reviewers reach them as notes');
  const dev = who('T11');
  step(canWrite(dev, `workspace/${ID}/app/server/index.js`) && canWrite(dev, `workspace/${ID}/4-build/backend.md`), 'a developer writes the product and their own notes');
  step(!canWrite(dev, `workspace/${ID}/2-product/requirements.md`) && !canWrite(dev, `workspace/${ID}/project.json`) && !canWrite(dev, 'scripts/company.js') && !canWrite(dev, `.claude/memory/projects/${ID}/T13.json`) && !canWrite(dev, `workspace/${ID}/app/.claude/settings.json`), 'and not the requirements, the project, the company or its state');
  step(canRun(dev, `cd workspace/${ID}/app && npm install`) && canRun(dev, 'npm test'), 'they run build commands');
  step(!['git push origin main', 'npm publish', 'curl https://example.com', 'rm x', 'bash x.sh', 'cd /etc', 'node scripts/company.js reset tools T1', 'node scripts/company.js status tools; node scripts/company.js finish tools', "sed -n 'w x' a.md", "sed -n 1p -i a.md", "sed -n -e '1w x' a.md"].some((c) => canRun(dev, c)), 'and cannot push, publish, reach out, or touch the flow');
  step(["sed -n '1,20p' a.md", "cut -d: -f1 a.md", 'node scripts/company.js status tools'].every((c) => canRun(dev, c)), 'they can read parts of files and see the status');
  const ask = (type, subagent_type, more = {}) => tool(type, 'Agent', { subagent_type, prompt: 'Why does this fail?', ...more }).code === 0;
  step(!ask(dev, 'co-code-reviewer') && !ask(dev, 'general-purpose') && !ask(dev, undefined) && !ask(dev, 'advisor', { run_in_background: true }), 'a developer cannot start other agents');
  step(ask(dev, 'advisor') && ask(dev, 'advisor') && ask(dev, 'advisor') && !ask(dev, 'advisor') && ask(who('T10'), 'advisor'), 'but may ask the advisor three questions, each for themselves');
  step(!ask('co-devops-engineer', 'advisor'), 'and only while their task runs');
  step(!canRun('co-devops-engineer', 'npm test') && !canWrite('co-devops-engineer', `workspace/${ID}/app/x`), 'someone without a running task has no rights');
  ['T10', 'T11', 'T12'].forEach((t) => { files(t); stop(who(t), pass(t)); });
  step(!work('T13', 'T14'), 'code review and integration are done');
  ['T15', 'T16', 'T17', 'T18'].forEach(start);
  step(!canWrite('co-qa-engineer', `workspace/${ID}/app/server/index.js`) && canWrite('co-qa-engineer', `workspace/${ID}/6-quality/qa.md`), 'testers write reports, never the product');
  ['T15', 'T16', 'T17', 'T18'].forEach(files);
  stop(who('T15'), pass('T15', { verdict: 'REVISE', findings: [must('T11', 'Two people can reserve the same drill')] }));
  ['T16', 'T17', 'T18'].forEach((t) => stop(who(t), pass(t)));
  step(state('T11').status === 'PENDING' && ['T13', 'T14', 'T15', 'T16', 'T17', 'T18'].every((t) => state(t).status === 'PENDING') && ['T10', 'T12'].every((t) => state(t).status === 'DONE'), 'a bug sends back the backend, and everything after it is checked again');
  step(start('T11').code === 0, 'the plan did not change, so no new approval is needed');
  files('T11'); stop(who('T11'), pass('T11'));
  step(!work('T13', 'T14', 'T15', 'T16', 'T17', 'T18'), 'the second round passes');

  section('Stages 7 and 8');
  step(cli('finish', ID).status === 1, 'the project cannot be closed before delivery');
  step(/Not recorded/.test(say(`go ${ID}`)), 'and cannot be released before it is accepted');
  step(!work('T19', 'T20'), 'documentation and acceptance against the brief are done');
  step(/go tools/.test(start('T21').err), 'shipping waits for the release');
  const session = hook('session-start.js', { hook_event_name: 'SessionStart' }).ctx;
  step(/Project tools/.test(session) && /finish tools/.test(session), 'a new session shows the open project');
  say(`go ${ID}`);
  step(start('T21').code === 0 && canRun(who('T21'), 'git push -u origin company/tools') && canRun(who('T21'), "gh pr create --title 'Tool sharing'"), `after "go ${ID}" the release engineer can push`);
  for (let i = 0; i < 4; i++) { stop(who('T21'), {}, { stop_hook_active: true }); start('T21'); }
  step(state('T21').status === 'PENDING' && /4 attempts used/.test(start('T21').err), 'after 4 failed attempts the human is asked');
  const done = cli('finish', ID);
  step(done.status === 0, 'the project closes; shipping is optional', done.stderr);
  step(start('T21').code === 2 && !/Project tools/.test(hook('session-start.js', { hook_event_name: 'SessionStart' }).ctx), 'and nothing more can run in it');
  step(cli('tell', ID, 'all', 'x').status === 1, 'or be told to it');

  section('An existing project');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'company-target-'));
  try {
    write('workspace/csv/project.json', JSON.stringify({ ...project, id: 'csv', target }));
    const ok = stop('co-project-manager', { signal: 'PROJECT_READY', projectId: 'csv' });
    const hand = (signal) => hook('stop-gate.js', { hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', agent_id: 'a1', agent_type: 'co-project-manager', tool_input: { message: JSON.stringify(signal) } });
    write('workspace/auto/project.json', JSON.stringify({ ...project, id: 'auto', goal: '' }));
    const bad = hand({ signal: 'PROJECT_READY', projectId: 'auto' });
    write('workspace/auto/project.json', JSON.stringify({ ...project, id: 'auto' }));
    const good = hand({ signal: 'PROJECT_READY', projectId: 'auto' });
    step(/goal is required/.test(bad.err) && good.code === 0 && company.load('auto'), 'in auto mode the project opens before the hand-back leaves, and a bad one is refused', good.err);
    step(stop('co-project-manager', { signal: 'PROJECT_READY', projectId: 'auto' }).code === 0, 'and the stop afterwards does not refuse it');
    step(ok.code === 0 && company.load('csv').staff['backend-developer'].writes[0] === `${target}/`, 'developers get the target folder', ok.err);
  } finally { fs.rmSync(target, { recursive: true, force: true }); }

  section('Test servers');
  const serve = (...a) => spawnSync('node', [path.join(__dirname, 'serve.js'), ...a], { encoding: 'utf8' });
  const port = '47813';
  const get = () => spawnSync('node', ['-e', `fetch('http://localhost:${port}').then((r) => r.text()).then(console.log, () => console.log('down'))`], { encoding: 'utf8' }).stdout.trim();
  const app = (text) => ['node', '-e', `require('http').createServer((q, r) => r.end('${text}')).listen(${port})`];
  const first = serve('start', port, TMP, ...app('old'));
  step(first.status === 0 && get() === 'old', 'a server starts in the background', first.stderr);
  serve('start', port, TMP, ...app('new'));
  step(get() === 'new', 'starting again replaces the old one');
  const pid = path.join(os.tmpdir(), `company-serve-${os.userInfo().uid}`, `${port}.pid`);
  const [keeper, stopFile] = JSON.parse(fs.readFileSync(pid, 'utf8'));
  fs.writeFileSync(pid, JSON.stringify([0, stopFile])); // no signal reaches it, as in the sandbox of a later command
  serve('stop', port);
  step(get() === 'down', 'it can be stopped even when it cannot be signalled');
  let left = true;
  try { process.kill(-keeper, 0); } catch { left = false; }
  step(!left, 'and leaves no process behind');
  const stranger = spawn(...((c) => [c[0], c.slice(1)])(app('other')), { stdio: 'ignore' });
  for (let i = 0; i < 50 && get() !== 'other'; i++);
  step(/still taken/.test(serve('stop', port).stderr), 'a server it did not start is reported, not called stopped');
  stranger.kill('SIGKILL');
  for (let i = 0; i < 50 && get() !== 'down'; i++);
  step(/boom/.test(serve('start', port, TMP, 'node', '-e', 'throw new Error("boom")').stderr), 'a server that crashes reports its log');
} catch (e) {
  step(false, 'dry run crashed', e.stack);
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} step(s) misbehaved.` : '\nCompany dry run complete.');
process.exit(failed ? 1 : 0);
