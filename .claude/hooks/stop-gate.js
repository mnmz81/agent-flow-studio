#!/usr/bin/env node
// SubagentStop: an agent may stop only with a valid completion signal.
//   0. Company: a valid project.json from co-project-manager opens the project; the result of any other staff
//      member is checked against their task and recorded. This runs outside the Bash sandbox, so it executes no
//      command that an agent wrote.
//      In auto mode staff end with the SubagentHandback tool, and by SubagentStop it is too late to refuse. So this
//      also runs before that tool (PreToolUse), and records the result there.
// For the 4 Angular pipeline agents:
//   1. Validate the signal (scripts/validate-signal.js): format, required outputs, SRS Gate 0-1,
//      AC → test traceability, coverage threshold.
//   2. Implementation Agent with verdict PASS: run lint/test/build once (when package.json exists).
// Exit 2 keeps the agent running and hands it the errors as its next instruction. On the second stop
// (stop_hook_active) it lets the agent end, to avoid a loop; the Orchestrator re-validates in signal-commit.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { validateSignal, extractSignal } = require('../../scripts/validate-signal');
const company = require('../../scripts/company');

const MEM_DIR = path.join(__dirname, '..', 'memory');
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; } };

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {}
const agent = input.agent_type;
const root = input.cwd ?? path.join(__dirname, '..', '..');

// An agent that hands back through the SubagentHandback tool leaves its report in that call, not in its last text
function finalText() {
  const last = input.last_assistant_message ?? '';
  if (extractSignal(last) || !input.agent_transcript_path) return last;
  try {
    const file = input.agent_transcript_path.replace(/^~(?=\/)/, require('os').homedir());
    for (const line of fs.readFileSync(file, 'utf8').trim().split('\n').reverse()) {
      const content = JSON.parse(line).message?.content;
      const call = Array.isArray(content) && content.find((c) => c.type === 'tool_use' && c.name === 'SubagentHandback');
      if (call) return String(call.input?.message ?? '');
    }
  } catch {}
  return last;
}
const refuse = (errors) => {
  process.stderr.write(`[stop-gate] Not done yet. Fix these, then end again with a corrected signal:\n- ${errors.join('\n- ')}\n`);
  process.exit(2);
};

// Opened a moment ago, by this same hook before the hand-back
const isOpen = (p) => { const locked = company.load(p.id); return Boolean(locked) && Object.keys(p).every((k) => JSON.stringify(p[k]) === JSON.stringify(locked[k])); };
// The project manager's result: a valid project.json opens the project
function openFrom(text) {
  const id = extractSignal(text)?.projectId;
  const errors = [];
  if (!/^[a-z0-9-]+$/.test(id ?? '')) errors.push('end with a ```json block: {"signal": "PROJECT_READY", "projectId": "<id>"}');
  else {
    let p = null;
    try { p = JSON.parse(fs.readFileSync(path.join(company.ROOT, 'workspace', id, 'project.json'), 'utf8')); } catch (e) { errors.push(`workspace/${id}/project.json: ${e.message}`); }
    if (p) {
      errors.push(...company.validateProject(p));
      if (p.id !== id) errors.push(`id "${p.id}" does not match the folder workspace/${id}/`);
      // With open questions the project stays closed until the human answers
      if (!errors.length && !p.openQuestions.length) errors.push(...[isOpen(p) ? null : company.openProject(p)].filter(Boolean));
    }
  }
  return errors;
}

if (input.hook_event_name === 'PreToolUse') {
  const message = String(input.tool_input?.message ?? '');
  if (agent === company.MANAGER) {
    const errors = openFrom(message);
    if (errors.length) refuse(errors); // no counter: the turn limit of the agent ends a loop
  } else if (String(agent).startsWith(company.PREFIX)) {
    const errors = company.handback(agent, extractSignal(message));
    if (errors.length) refuse(errors);
  }
  process.exit(0);
}

const text = finalText();
if (agent === company.MANAGER) {
  const errors = openFrom(text);
  if (errors.length && !input.stop_hook_active) refuse(errors);
  process.exit(0);
}
if (String(agent).startsWith(company.PREFIX)) {
  const errors = company.complete(agent, extractSignal(text), Boolean(input.stop_hook_active));
  if (errors.length) refuse(errors);
  process.exit(0);
}

if (input.stop_hook_active) process.exit(0);
const errors = validateSignal(agent, text, {
  root,
  wm: readJson(process.env.WM_PATH ?? path.join(MEM_DIR, 'working-memory.json')),
  ltm: readJson(process.env.LTM_PATH ?? path.join(MEM_DIR, 'long-term-memory.json')),
});

if (!errors.length && agent === 'implementation-agent' && extractSignal(text)?.verdict === 'PASS' &&
    fs.existsSync(path.join(root, 'package.json'))) {
  try {
    execSync('npm run lint --if-present && npm test && npm run build --if-present', {
      cwd: root, env: { ...process.env, CI: 'true' }, stdio: 'pipe', timeout: 540_000,
    });
  } catch (e) {
    const log = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim().split('\n').slice(-30).join('\n');
    errors.push(`local CI failed (npm run lint && npm test && npm run build). Last lines:\n${log}`);
  }
}

if (errors.length) refuse(errors);
process.exit(0);
