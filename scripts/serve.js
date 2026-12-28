#!/usr/bin/env node
// Lets an agent run a server without leaving it behind: a stale server from an earlier round would make the
// next test run check old code.
//   node scripts/serve.js start <port> <folder> <command...>   replace what this script runs on the port, wait
//                                                              until it answers, print where its log is
//   node scripts/serve.js stop <port>
// A server stops by itself after an hour.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const [cmd, portArg, folder, ...command] = process.argv.slice(2);
const port = Number(portArg);
const base = path.join(os.tmpdir(), `company-serve-${port}`);
const HOUR = 3_600_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const answers = () => new Promise((resolve) => {
  const s = net.connect({ port, host: 'localhost' }, () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});

async function stop() {
  let pid = 0;
  try { pid = Number(fs.readFileSync(`${base}.pid`, 'utf8')); } catch { return; }
  fs.rmSync(`${base}.pid`, { force: true });
  if (pid > 1) try { process.kill(-pid, 'SIGTERM'); } catch {} // the whole group: npm start has children
  for (let i = 0; i < 20 && await answers(); i++) await sleep(100);
  if (pid > 1) try { process.kill(-pid, 'SIGKILL'); } catch {}
}

async function main() {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !['start', 'stop'].includes(cmd) || (cmd === 'start' && !command.length)) {
    throw new Error('usage: serve.js start <port> <folder> <command...> | stop <port>');
  }
  await stop();
  // The sandbox of a later command may not be allowed to end a server that an earlier one started: say so
  if (await answers()) throw new Error(`port ${port} is still taken, by a server this script could not stop or did not start. Use another port and report it`);
  if (cmd === 'stop') return console.log(`Port ${port} is free.`);
  const log = fs.openSync(`${base}.log`, 'w');
  // A small parent process leads the group, passes the output on, and ends everything after an hour
  const keeper = `const c=require('child_process').spawn(process.argv[1],process.argv.slice(2),{stdio:'inherit'});` +
    `c.on('error',(e)=>{console.error(e.message);process.exit(1)});c.on('exit',(x)=>process.exit(x??1));` +
    `setTimeout(()=>process.kill(-process.pid,'SIGKILL'),${HOUR});`;
  const child = spawn(process.execPath, ['-e', keeper, ...command], { cwd: path.resolve(folder), detached: true, stdio: ['ignore', log, log] });
  let ended = false;
  child.on('exit', () => { ended = true; });
  fs.writeFileSync(`${base}.pid`, String(child.pid));
  for (let i = 0; i < 300 && !ended; i++) {
    if (await answers()) {
      child.unref();
      return console.log(`Running on http://localhost:${port}, log: ${base}.log`);
    }
    await sleep(200);
  }
  await stop();
  throw new Error(`the server ${ended ? 'ended' : 'did not answer within a minute'}. Its log:\n${fs.readFileSync(`${base}.log`, 'utf8').slice(-3000)}`);
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
