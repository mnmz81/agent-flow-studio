#!/bin/bash
# Run an open company project with nobody at the keyboard, until the human must answer or approve.
# Usage: scripts/company-run.sh <project-id> [extra instructions] [claude options...]
#   It runs in auto mode: Claude Code decides on each command. Commands the human agreed to can be passed as allowed:
#   company-run.sh my-app "" --allowedTools "Bash(pytest *)". The gate and the sandbox still apply.
#   The log goes to workspace/<id>/runs/. Prints the final report, the cost and the calls that were refused.
#   A Python product: if its folder has a .venv, python3 and pytest come from there.
set -euo pipefail
cd "$(dirname "$0")/.."
id=${1:?usage: company-run.sh <project-id> [extra instructions]}
[[ $id =~ ^[a-z0-9-]+$ && -f .claude/projects/$id/project.json ]] || { echo "no open project '$id'" >&2; exit 1; }

app=$(node -p "path.resolve(JSON.parse(fs.readFileSync('.claude/projects/$id/project.json', 'utf8')).app)")
mkdir -p "$app" "workspace/$id/runs"
log=workspace/$id/runs/$(date +%Y%m%d-%H%M%S).jsonl
# Staff can write to .venv, and the hooks run node and git outside the sandbox. So .venv/bin itself never goes on
# the PATH: only the two wrappers in scripts/venv-bin, which staff cannot change.
if [[ -d $app/.venv/bin ]]; then export VIRTUAL_ENV=$app/.venv PATH=$PWD/scripts/venv-bin:$PATH; fi
# Without this, staff that work longer than 10 minutes are cut off in the middle
export CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0
# Nothing leaves this machine from an unattended run. Command patterns can be written around, so git itself also gets
# no usable push address, and gh and npm get no login.
# A repo can name its own push address, which ignores that, so git gets no saved login either.
export GIT_CONFIG_COUNT=5 GIT_CONFIG_KEY_{0,1,2,3}=url.blocked://unattended-run/.pushInsteadOf \
  GIT_CONFIG_VALUE_0=https:// GIT_CONFIG_VALUE_1=git@ GIT_CONFIG_VALUE_2=ssh:// GIT_CONFIG_VALUE_3=http:// \
  GIT_CONFIG_KEY_4=credential.helper GIT_CONFIG_VALUE_4= GIT_ASKPASS=/usr/bin/false \
  GIT_SSH_COMMAND=/usr/bin/false GIT_TERMINAL_PROMPT=0 \
  GH_CONFIG_DIR=/var/empty GH_TOKEN=none NPM_CONFIG_USERCONFIG=/dev/null
unset GITHUB_TOKEN NODE_AUTH_TOKEN NPM_TOKEN

prompt="Use the \`company\` skill to continue the open project \`$id\` from where it stands (step 2, run the flow).
Nobody is at the keyboard. Go on until the human must answer, approve or release, or until something truly blocks, and then stop and report: status, what was finished, defaults you chose, open findings, and every place where the flow needed a retry.
Never type or simulate \`approve\` or \`go\`. Do not push, publish or deploy. Do not read .env files. Do not change the company itself.
${2:-}"
code=0
# auto, not acceptEdits: a run started from the desktop app is held to auto, and falls back to asking otherwise
printf '%s' "$prompt" | claude -p --permission-mode auto --add-dir "$app" --disallowedTools "Bash(git push)" "Bash(git push *)" "Bash(git * push*)" "Bash(gh *)" "Bash(*npm publish*)" --output-format stream-json --verbose "${@:3}" > "$log" 2> "$log.err" || code=$?

echo "log: $log (exit $code)"
grep -m1 '"subtype":"init"' "$log" | grep -q '"permissionMode":"default"' && echo 'warning: the run was in default mode, so edits were refused' >&2
node -e '
const r = require("fs").readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((d) => d.type === "result").pop();
if (!r) { console.error("the run ended without a result"); process.exit(1); }
console.log(`${r.result}\n\ncost: $${r.total_cost_usd?.toFixed(2)}   session: ${r.session_id}`);
for (const d of r.permission_denials ?? []) console.log(`refused: ${d.tool_name} ${JSON.stringify(d.tool_input).slice(0, 160)}`);
' "$log" || { tail -5 "$log.err" >&2; exit 1; }
exit $code
