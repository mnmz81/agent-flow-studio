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
// The temp folder can be shared, so the files live in a folder that only this user can write
const dir = path.join(os.tmpdir(), `company-serve-${os.userInfo().uid}`);
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const own = fs.lstatSync(dir);
if (!own.isDirectory() || (process.getuid && own.uid !== process.getuid()) || (process.getuid && own.mode & 0o022)) throw new Error(`${dir} is not a private folder of this user`);
const base = path.join(dir, String(port));
const HOUR = 3_600_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const answers = () => new Promise((resolve) => {
  const s = net.connect({ port, host: 'localhost' }, () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});

async function stop() {
  let pid = 0;
  let stopFile = '';
  try { [pid, stopFile] = JSON.parse(fs.readFileSync(`${base}.pid`, 'utf8')); } catch { return; }
  fs.rmSync(`${base}.pid`, { force: true });
  if (pid > 1) try { process.kill(-pid, 'SIGTERM'); } catch {} // the whole group: npm start has children
  // The sandbox may not let this command signal a server that an earlier command started. So ask its parent process,
  // which ends the group from inside.
  fs.writeFileSync(stopFile, '');
  for (let i = 0; i < 30 && await answers(); i++) await sleep(100);
  if (pid > 1) try { process.kill(-pid, 'SIGKILL'); } catch {}
}

async function main() {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !['start', 'stop'].includes(cmd) || (cmd === 'start' && !command.length)) {
    throw new Error('usage: serve.js start <port> <folder> <command...> | stop <port>');
  }
  await stop();
  if (await answers()) throw new Error(`port ${port} is still taken, by a server this script could not stop or did not start. Use another port and report it. Do not wait for it to end`);
  if (cmd === 'stop') return console.log(`Port ${port} is free.`);
  const log = fs.openSync(`${base}.log`, 'w');
  // Every server has its own stop file: a new one never takes away the signal meant for the old one
  const stopFile = `${base}.${Date.now()}.stop`;
  // A small parent process leads the group, passes the output on, and ends everything after an hour or when asked
  const keeper = `const c=require('child_process').spawn(process.argv[1],process.argv.slice(2),{stdio:'inherit'});` +
    `c.on('error',(e)=>{console.error(e.message);process.exit(1)});c.on('exit',(x)=>process.exit(x??1));` +
    `const end=()=>process.kill(-process.pid,'SIGKILL');setTimeout(end,${HOUR});` +
    `setInterval(()=>{if(require('fs').existsSync(${JSON.stringify(stopFile)})){require('fs').rmSync(${JSON.stringify(stopFile)});end()}},200);`;
  const child = spawn(process.execPath, ['-e', keeper, ...command], { cwd: path.resolve(folder), detached: true, stdio: ['ignore', log, log] });
  let ended = false;
  child.on('exit', () => { ended = true; });
  fs.writeFileSync(`${base}.pid`, JSON.stringify([child.pid, stopFile]));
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
