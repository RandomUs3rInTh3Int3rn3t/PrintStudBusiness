/**
 * PH ID Studio - Offline-Safe GitHub Auto-Updater
 * Runs automatically when Start-PH-ID-Studio.bat launches (when server is not already running).
 *
 * Behavior:
 *  - Checks if .git/ and `git` CLI exist; if not, skips cleanly.
 *  - Fast 2-second TCP reachability check to github.com:443; if offline, skips immediately.
 *  - Non-interactive `git fetch` (never hangs on auth prompts; 12s timeout).
 *  - Skips if local working tree has uncommitted changes (protects dev edits).
 *  - Fast-forward pulls `origin/main` only when newer commits exist.
 *  - Automatically runs `npm install` (only if package*.json changed) and `npm run build`
 *    so `dist/` is always up to date with zero manual commands.
 *  - Never blocks app startup on any failure (always exits 0).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const GIT_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
};

function runGit(args, timeoutMs = 10000) {
  return execFileSync('git', args, {
    cwd: ROOT,
    env: GIT_ENV,
    timeout: timeoutMs,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function runNpm(args) {
  const res = spawnSync(NPM_CMD, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: false,
  });
  return res.status === 0;
}

function checkGitHubReachable(timeoutMs = 2000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const socket = net.createConnection({ host: 'github.com', port: 443 });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      done(false);
    });
    socket.once('error', () => {
      socket.destroy();
      done(false);
    });
  });
}

async function main() {
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    console.log('[Update] Auto-update skipped (not a Git clone).');
    return;
  }

  try {
    runGit(['--version'], 3000);
  } catch {
    console.log('[Update] Auto-update skipped (Git is not installed).');
    return;
  }

  // Ensure origin remote exists
  let remoteUrl = '';
  try {
    remoteUrl = runGit(['remote', 'get-url', 'origin'], 3000);
  } catch {
    console.log('[Update] Auto-update skipped (no Git remote configured).');
    return;
  }
  if (!remoteUrl) return;

  // Quick 2-second offline check so offline shop PCs never wait
  const online = await checkGitHubReachable(2000);
  if (!online) {
    console.log('[Update] Offline - skipping GitHub update check.');
    return;
  }

  // Protect uncommitted local edits (e.g., on your main dev PC)
  let dirty = '';
  try {
    dirty = runGit(['status', '--porcelain'], 4000);
  } catch {
    return;
  }
  if (dirty.length > 0) {
    console.log('[Update] Local uncommitted changes detected - skipping auto-update.');
    return;
  }

  let branch = 'main';
  try {
    const cur = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], 3000);
    if (cur && cur !== 'HEAD') branch = cur;
  } catch {
    // Default to main
  }

  console.log(`[Update] Checking GitHub (${branch}) for updates...`);
  try {
    runGit(['fetch', '--quiet', 'origin', branch], 12000);
  } catch {
    console.log('[Update] Could not fetch from GitHub (offline or sign-in needed) - starting local version.');
    return;
  }

  let localSha = '';
  let remoteSha = '';
  try {
    localSha = runGit(['rev-parse', 'HEAD'], 3000);
    remoteSha = runGit(['rev-parse', `origin/${branch}`], 3000);
  } catch {
    console.log('[Update] Remote branch not published yet - starting local version.');
    return;
  }

  if (localSha === remoteSha) {
    console.log('[Update] Already up to date.');
    return;
  }

  // Only fast-forward if local is behind remote (never overwrite ahead/local commits)
  let behindCount = 0;
  let aheadCount = 0;
  try {
    const counts = runGit(['rev-list', '--left-right', '--count', `HEAD...origin/${branch}`], 3000);
    const parts = counts.split(/\s+/).map((n) => parseInt(n, 10) || 0);
    aheadCount = parts[0] || 0;
    behindCount = parts[1] || 0;
  } catch {
    return;
  }

  if (behindCount === 0) {
    console.log('[Update] Local version is ahead of GitHub - starting local version.');
    return;
  }
  if (aheadCount > 0) {
    console.log('[Update] Local branch has diverged from GitHub - skipping auto-update.');
    return;
  }

  let changedFiles = [];
  let latestSubject = '';
  try {
    changedFiles = runGit(['diff', '--name-only', `${localSha}..${remoteSha}`], 4000)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    latestSubject = runGit(['log', '-1', '--pretty=%s', remoteSha], 3000);
  } catch {
    // Non-fatal
  }

  console.log(
    `[Update] Found ${behindCount} new update${behindCount === 1 ? '' : 's'}${
      latestSubject ? `: "${latestSubject}"` : ''
    }`
  );
  console.log('[Update] Downloading update from GitHub...');

  try {
    runGit(['pull', '--ff-only', '--quiet', 'origin', branch], 20000);
  } catch {
    console.log('[Update] Could not apply update cleanly - continuing with current version.');
    return;
  }

  const depsChanged = changedFiles.some(
    (f) => f === 'package.json' || f === 'package-lock.json'
  );
  if (depsChanged) {
    console.log('[Update] Dependencies changed - running npm install...');
    if (!runNpm(['install'])) {
      console.log('[Update] npm install failed - continuing with existing dependencies.');
    }
  }

  const needsRebuild = changedFiles.some(
    (f) =>
      f.startsWith('src/') ||
      f === 'index.html' ||
      f === 'vite.config.js' ||
      f === 'tailwind.config.js' ||
      f === 'postcss.config.js' ||
      f === 'package.json' ||
      f === 'package-lock.json'
  );

  if (needsRebuild || !fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    console.log('[Update] Rebuilding production bundle (dist/)...');
    if (!runNpm(['run', 'build'])) {
      console.log('[Update] Build failed - starting previous build if available.');
      return;
    }
  }

  console.log('[Update] Updated successfully! Launching PH ID Studio...');
}

main()
  .catch(() => {
    console.log('[Update] Update check skipped - starting local version.');
  })
  .finally(() => {
    process.exit(0);
  });
