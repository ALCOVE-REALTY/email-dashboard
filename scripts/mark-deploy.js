// Tags the current commit on `main` as a confirmed-live production
// deploy point, for scripts/deploy-rollback.js to roll back to later.
//
// Alcove Deploy (CLAUDE.md "Deployment" section) has no public API/CLI
// and no deploy history Claude can read - a push to origin/main is NOT a
// deploy, and nothing here can see whether a deploy actually succeeded.
// So this script trusts YOU to only run it after you've verified, with
// real checks (deploy log shows "HEAD is now at <this commit>", the live
// site actually reflects the change), that this exact commit is genuinely
// live - not merely pushed.
//
// Run manually, right after that verification:
//   node scripts/mark-deploy.js
//
// Creates an annotated tag `prod-deploy-<timestamp>-<shortsha>` locally.
// Never pushes it - pushing is always a separate, explicit step (this
// project's own hard rule: never push without explicit instruction), and
// printed as the one remaining command.
//
// Uses spawnSync with argument arrays (never a shell-interpolated
// string) for every git call - see deploy-rollback.js's own header for
// why (a quoted glob silently matched nothing under cmd.exe, confirmed
// live).
const { spawnSync } = require('child_process');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

function git(args) {
  const res = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  if (res.status !== 0) throw new Error((res.stderr || res.stdout || 'git ' + args.join(' ') + ' failed').trim());
  return (res.stdout || '').trim();
}

function main() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main') {
    console.error('Refusing: current branch is "' + branch + '", not "main".');
    console.error('Alcove Deploy only ever deploys main - switch to main (matching what is actually live) before tagging.');
    process.exit(1);
  }
  const status = git(['status', '--porcelain']);
  if (status) {
    console.error('Refusing: working tree is not clean:\n' + status);
    process.exit(1);
  }

  const fullSha = git(['rev-parse', 'HEAD']);
  const shortSha = git(['rev-parse', '--short', 'HEAD']);
  const subject = git(['log', '-1', '--format=%s']);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').slice(0, 15);
  const tagName = 'prod-deploy-' + stamp + '-' + shortSha;

  git(['tag', '-a', tagName, '-m', 'Confirmed live in production: ' + subject]);

  console.log('Tagged ' + tagName + ' -> ' + fullSha);
  console.log('(' + subject + ')');
  console.log('');
  console.log('This tag exists locally only. To make it available for a rollback from');
  console.log('any checkout (recommended), push it explicitly:');
  console.log('  git push origin ' + tagName);
}

main();
