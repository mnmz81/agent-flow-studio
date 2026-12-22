#!/usr/bin/env node
// UserPromptSubmit: record a human approval for a company project. Only a prompt that is exactly
// "approve <projectId>" (the plan) or "go <projectId>" (shipping) counts. The file it writes is out of reach for every agent and
// for the Orchestrator, so no model can approve its own plan.
const fs = require('fs');
const { humanSays } = require('../../scripts/company');

let prompt = '';
try {
  prompt = JSON.parse(fs.readFileSync(0, 'utf8')).prompt ?? '';
} catch {}
const said = humanSays(prompt);
if (said) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: said } }));
process.exit(0);
