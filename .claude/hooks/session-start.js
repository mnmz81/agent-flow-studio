#!/usr/bin/env node
// SessionStart (Orchestrator) and SubagentStart (each agent): inject the relevant LTM slice.
// An ADR/pattern is kept when its `agents` (if any) include the receiving agent and its
// `tags` (if any) meet the feature's `featureKeywords` in working memory. projectMeta and
// conventions always go in. The Orchestrator sees every agent's items.
const fs = require('fs');
const path = require('path');
const factory = require('../../scripts/factory');

const MEM_DIR = path.join(__dirname, '..', 'memory');
const LTM_PATH = process.env.LTM_PATH ?? path.join(MEM_DIR, 'long-term-memory.json');
const WM_PATH = process.env.WM_PATH ?? path.join(MEM_DIR, 'working-memory.json');

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  // No or bad stdin: treat as Orchestrator SessionStart
}
const event = input.hook_event_name === 'SubagentStart' ? 'SubagentStart' : 'SessionStart';
const agent = event === 'SubagentStart' ? input.agent_type : null;

// Generated factory agents get their task contract, plus only the LTM items scoped to "factory" or to their kind:
// the stack and conventions in LTM describe the Angular line, not whatever this team is building.
const fx = agent?.startsWith(factory.PREFIX) ? factory.findAgent(agent) : null;
if (agent === 'factory-architect' || fx) {
  const scopes = ['factory', agent, ...(fx ? [`factory-${fx.agent.kind}`] : [])];
  const ltm = readJson(LTM_PATH, {});
  const items = [...(ltm.adrs ?? []), ...(ltm.patterns ?? [])].filter((i) => i.agents?.some((a) => scopes.includes(a)));
  const parts = [
    ...(fx ? [factory.taskContext(agent)] : []),
    ...(items.length ? [`## Lessons from earlier runs\n\n\`\`\`json\n${JSON.stringify(items, null, 2)}\n\`\`\``] : []),
  ].filter(Boolean);
  if (parts.length) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: parts.join('\n\n') } }));
  process.exit(0);
}

// A new session: rebuild the agents of open runs (they are git-ignored) and show the Orchestrator where they stand
let openRuns = '';
if (!agent) {
  try {
    factory.syncAgents();
    openRuns = factory.runIds().filter((id) => !factory.isFinished(id)).map(factory.statusText).join('\n\n');
  } catch (err) {
    process.stderr.write(`[session-start] factory runs not loaded: ${err.message}\n`);
  }
}

try {
  const ltm = JSON.parse(fs.readFileSync(LTM_PATH, 'utf8'));
  const keywords = (readJson(WM_PATH, {}).featureKeywords ?? []).map((k) => k.toLowerCase());

  const relevant = (item) =>
    (!agent || !item.agents || item.agents.includes(agent)) &&
    (!keywords.length || !item.tags || item.tags.some((t) => keywords.includes(t.toLowerCase())));

  const slice = {
    projectMeta: ltm.projectMeta,
    conventions: ltm.conventions,
    adrs: (ltm.adrs ?? []).filter(relevant),
    patterns: (ltm.patterns ?? []).filter(relevant),
  };
  const context = [
    `## Long-term Memory (project knowledge${agent ? ` for ${agent}` : ''})`,
    '',
    '```json',
    JSON.stringify(slice, null, 2),
    '```',
    ...(openRuns ? ['', '## Open factory runs', '', openRuns] : []),
  ].join('\n');
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: event, additionalContext: context }
  }));
} catch (err) {
  process.stderr.write(`[session-start] LTM not found or unreadable: ${err.message}\n`);
}
process.exit(0);
