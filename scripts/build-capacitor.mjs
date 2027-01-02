import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const LOCK_FILE = path.join(ROOT_DIR, '.capacitor-build.lock');
const STAGING_DIR = path.join(ROOT_DIR, '.capacitor-build-staging');

/**
 * Exact list of server-only Next.js files (Middleware, Server Actions, Auth Callback,
 * Android install page and API Route Handlers) that remain hosted on Vercel and are temporarily
 * renamed in-place (with a full backup in STAGING_DIR) during Next.js static export.
 *
 * Renaming individual files in-place avoids Windows NTFS EPERM directory lock errors
 * caused by IDE folder watchers while keeping every directory in place.
 */
const SERVER_FILES_RELATIVE = [
  'src/middleware.ts',
  'src/app/install/page.tsx',
  'src/app/actions/pennywise-actions.ts',
  'src/app/auth/callback/route.ts',
  'src/app/api/accounts/route.ts',
  'src/app/api/accounts/[id]/route.ts',
  'src/app/api/ai/chat/route.ts',
  'src/app/api/ai/gemini/key/route.ts',
  'src/app/api/ai/gemini/validate/route.ts',
  'src/app/api/auth/delete/route.ts',
  'src/app/api/auth/recovery/route.ts',
  'src/app/api/auth/resend/route.ts',
  'src/app/api/auth/login/route.ts',
  'src/app/api/auth/logout/route.ts',
  'src/app/api/auth/signup/route.ts',
  'src/app/api/goals/route.ts',
  'src/app/api/goals/[id]/route.ts',
  'src/app/api/goals/contributions/route.ts',
  'src/app/api/goals/recurring/route.ts',
  'src/app/api/ledger/route.ts',
  'src/app/api/profile/route.ts',
  'src/app/api/receipts/scan/route.ts',
  'src/app/api/recurring/route.ts',
  'src/app/api/recurring/[id]/route.ts',
  'src/app/api/recurring/[id]/occurrences/route.ts',
  'src/app/api/transactions/route.ts',
  'src/app/api/transactions/[id]/route.ts',
  'src/app/api/transfers/route.ts',
  'src/app/api/transfers/[id]/route.ts',
];

const SERVER_TARGETS = SERVER_FILES_RELATIVE.map((relPath) => {
  const fullSrc = path.join(ROOT_DIR, ...relPath.split('/'));
  const fullParked = `${fullSrc}.capacitor-staged`;
  const fullBackup = path.join(STAGING_DIR, ...relPath.split('/'));
  return {
    relPath,
    src: fullSrc,
    parked: fullParked,
    backup: fullBackup,
  };
});

let lockFd = null;
let isRestoring = false;

function acquireLock() {
  try {
    lockFd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeFileSync(
      lockFd,
      JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })
    );
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      throw new Error(
        `Concurrent build prevented: Lock file already exists at ${LOCK_FILE}.`
      );
    }
    throw err;
  }
}

function releaseLock() {
  try {
    if (lockFd !== null) {
      fs.closeSync(lockFd);
      lockFd = null;
    }
    if (fs.existsSync(LOCK_FILE)) {
      fs.unlinkSync(LOCK_FILE);
    }
  } catch (err) {
    console.error('[build-capacitor] Warning releasing lock file:', err);
  }
}

function verifyPreFlight() {
  if (fs.existsSync(STAGING_DIR)) {
    const existingEntries = fs.readdirSync(STAGING_DIR);
    if (existingEntries.length > 0) {
      throw new Error(
        `Safety abort: Staging directory ${STAGING_DIR} is not empty. Refusing to overwrite existing staged files.`
      );
    }
  }

  for (const target of SERVER_TARGETS) {
    if (!fs.existsSync(target.src)) {
      throw new Error(
        `Pre-flight check failed: Required source file does not exist: ${target.src}`
      );
    }
    if (fs.existsSync(target.parked)) {
      throw new Error(
        `Pre-flight check failed: Parked file already exists: ${target.parked}`
      );
    }
    if (fs.existsSync(target.backup)) {
      throw new Error(
        `Pre-flight check failed: Backup file already exists: ${target.backup}`
      );
    }
  }
}

function stageServerFiles() {
  for (const target of SERVER_TARGETS) {
    fs.mkdirSync(path.dirname(target.backup), { recursive: true });
    // Copy to backup staging first without overwriting
    fs.copyFileSync(target.src, target.backup, fs.constants.COPYFILE_EXCL);
    // Rename in-place within the same directory so Next.js ignores the route during export
    fs.renameSync(target.src, target.parked);
  }
}

function restoreServerFiles() {
  if (isRestoring) return;
  isRestoring = true;

  const errors = [];

  for (const target of [...SERVER_TARGETS].reverse()) {
    try {
      if (fs.existsSync(target.parked)) {
        if (fs.existsSync(target.src)) {
          errors.push(
            `Collision detected while restoring ${target.relPath}: Both ${target.src} and ${target.parked} exist.`
          );
          continue;
        }
        fs.renameSync(target.parked, target.src);
      } else if (!fs.existsSync(target.src) && fs.existsSync(target.backup)) {
        fs.copyFileSync(target.backup, target.src, fs.constants.COPYFILE_EXCL);
      }
    } catch (err) {
      errors.push(`Failed to restore ${target.relPath}: ${err.message}`);
    }
  }

  // Verify every single file is restored at its original path and no parked file remains
  for (const target of SERVER_TARGETS) {
    if (!fs.existsSync(target.src)) {
      errors.push(`Verification failed: ${target.src} was not restored.`);
    }
    if (fs.existsSync(target.parked)) {
      errors.push(`Verification failed: ${target.parked} still exists.`);
    }
  }

  if (errors.length > 0) {
    console.error('\n[build-capacitor] CRITICAL RESTORATION ERRORS:');
    for (const msg of errors) {
      console.error(`  - ${msg}`);
    }
    console.error(
      `[build-capacitor] Backup directory preserved at ${STAGING_DIR} for recovery.`
    );
    isRestoring = false;
    throw new Error('Failed to restore all server files cleanly.');
  }

  // Only remove backup staging directory after 100% of original files are verified intact
  if (fs.existsSync(STAGING_DIR)) {
    fs.rmSync(STAGING_DIR, { recursive: true, force: true });
  }

  isRestoring = false;
}

function handleSignal(signal) {
  console.warn(`\n[build-capacitor] Received ${signal}. Restoring server files...`);
  try {
    restoreServerFiles();
  } catch (err) {
    console.error('[build-capacitor] Restoration failed during signal handling:', err);
    process.exit(2);
  } finally {
    releaseLock();
  }
  process.exit(130);
}

process.on('SIGINT', () => handleSignal('SIGINT'));
process.on('SIGTERM', () => handleSignal('SIGTERM'));

function main() {
  console.log('[build-capacitor] Starting Capacitor static frontend build...');
  acquireLock();

  let buildSucceeded = false;

  try {
    verifyPreFlight();
    console.log(
      `[build-capacitor] Pre-flight check passed (${SERVER_TARGETS.length} server files verified). Staging server-only routes...`
    );
    stageServerFiles();

    // Clear .next cached route types so Next.js type validator only checks client/static routes
    const nextTypesDir = path.join(ROOT_DIR, '.next', 'types');
    if (fs.existsSync(nextTypesDir)) {
      fs.rmSync(nextTypesDir, { recursive: true, force: true });
    }

    const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
    const result = spawnSync(process.execPath, [nextBin, 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: {
        ...process.env,
        CAPACITOR_BUILD: 'true',
      },
    });

    if (result.status !== 0) {
      throw new Error(`Next.js static export build failed with exit code ${result.status}`);
    }

    // Public downloads belong only on the website. Never package an APK inside its successor.
    fs.rmSync(path.join(ROOT_DIR, 'out', 'downloads', 'PennyWise.apk'), { force: true });
    buildSucceeded = true;
  } finally {
    console.log('[build-capacitor] Restoring server-only files and verifying repository state...');
    try {
      restoreServerFiles();
      console.log(
        `[build-capacitor] All ${SERVER_TARGETS.length} server-only files verified restored.`
      );
    } finally {
      releaseLock();
    }
  }

  if (!buildSucceeded) {
    process.exit(1);
  }

  console.log('[build-capacitor] Static frontend export complete in ./out');
}

main();
