#!/usr/bin/env node
// UserPromptSubmit: record a human approval for a factory run. Only a prompt that is exactly
// "approve <runId>" or "go <runId> <agent>" counts. The file it writes is out of reach for every agent and
// for the Orchestrator, so no model can approve its own plan.
const fs = require('fs');
const { humanSays } = require('../../scripts/factory');

let prompt = '';
try {
  prompt = JSON.parse(fs.readFileSync(0, 'utf8')).prompt ?? '';
} catch {}
const said = humanSays(prompt);
if (said) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: said } }));
process.exit(0);
