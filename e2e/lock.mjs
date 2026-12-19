// One browser test run at a time on this computer. Two runs at once fight
// over port 3200 and the processor, and that is where most "one-off
// timeouts" came from. The lock is a folder in the repository's shared .git
// folder, so it covers every session and every worktree of this repository.
// A lock left by a run that has stopped (its process is gone) is taken over.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};

export async function acquireLock(root, { what, log, waitMinutes = 120 }) {
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim();
  const dir = path.resolve(root, common, 'stemwise-browser-tests.lock');
  const info = path.join(dir, 'owner.json');
  const me = { pid: process.pid, what, folder: root, since: new Date().toISOString() };
  const deadline = Date.now() + waitMinutes * 60_000;
  let told = false;
  for (;;) {
    try {
      mkdirSync(dir);
      writeFileSync(info, JSON.stringify(me, null, 2));
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let owner = null;
      try {
        owner = JSON.parse(readFileSync(info, 'utf8'));
      } catch {}
      if (owner && !alive(owner.pid)) {
        log(`taking over a lock left by a stopped run (pid ${owner.pid}).`);
        rmSync(dir, { recursive: true, force: true });
        continue;
      }
      if (!owner) {
        // Just being written by another run; or left empty by a crash long ago.
        await new Promise((r) => setTimeout(r, 2_000));
        try {
          JSON.parse(readFileSync(info, 'utf8'));
        } catch {
          rmSync(dir, { recursive: true, force: true });
        }
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error(`Another browser test run (pid ${owner.pid}, ${owner.what}, since ${owner.since}) still has the lock after ${waitMinutes} minutes.`);
      }
      if (!told) {
        log(`waiting for another browser test run to finish (pid ${owner.pid}, ${owner.what}, in ${owner.folder}, since ${owner.since})…`);
        told = true;
      }
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      const owner = JSON.parse(readFileSync(info, 'utf8'));
      if (owner.pid === process.pid) rmSync(dir, { recursive: true, force: true });
    } catch {}
  };
}
