// One-command rollback PREPARATION for Alcove Deploy.
//
// Alcove Deploy (CLAUDE.md "Deployment" section) has no public API/CLI -
// deploying is always a human action: push to origin/main, then click
// "Deploy now" in its dashboard. This script cannot do that click, and
// deliberately never pushes anything itself (this project's own hard
// rule: never push without explicit instruction). What it CAN do in one
// command is the part that's actually error-prone under pressure during
// a real incident: correctly compute and stage the exact code change
// that undoes a bad deploy, as a single, reviewable, non-destructive
// `git revert` commit (never a history-rewriting reset/force-push) -
// leaving only the two manual steps the platform and this project's own
// rules require anyway.
//
// Usage:
//   node scripts/deploy-rollback.js --list
//     Lists known production deploy points (tags created by
//     scripts/mark-deploy.js), oldest first.
//
//   node scripts/deploy-rollback.js [--to <tag-or-sha>]
//     DRY RUN (default, no flag needed) - shows the target and exactly
//     which commits would be reverted. Changes nothing.
//     With no --to, defaults to the SECOND-most-recent prod-deploy-*
//     tag (i.e. "the version before the one currently live") - needs at
//     least 2 tags to pick that default; pass --to explicitly otherwise.
//
//   node scripts/deploy-rollback.js --yes [--to <tag-or-sha>]
//     Actually creates ONE revert commit on top of HEAD undoing
//     everything back to the target. Aborts cleanly (no partial state)
//     on any conflict. Working tree must be clean, branch must be main.
//
// After a successful --yes run, the exact remaining steps are printed:
// review the commit, `git push origin main`, click "Deploy now" for the
// Workforce-Intelligence project in the Alcove Deploy dashboard, then
// confirm the deploy log shows the new commit and re-check the live site.
//
// Every git call below goes through spawnSync with an argument ARRAY,
// never a single shell-interpolated string - a tag glob or commit
// subject containing a quote/colon/paren is common, and manual string-
// quoting for git commands is reliably wrong on at least one of
// cmd.exe/PowerShell/bash (confirmed live: cmd.exe does not strip single
// quotes the way bash does, so a quoted glob silently matched nothing).
const { spawnSync } = require('child_process');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

function git(args) {
  const res = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  if (res.status !== 0) {
    const err = new Error((res.stderr || res.stdout || 'git ' + args.join(' ') + ' failed').trim());
    err.gitArgs = args;
    throw err;
  }
  return (res.stdout || '').trim();
}
function gitOrNull(args) {
  try { return git(args); } catch (err) { return null; }
}

function listTags() {
  const out = gitOrNull(['tag', '-l', 'prod-deploy-*', '--sort=creatordate']);
  return out ? out.split('\n').filter(Boolean) : [];
}

function describeTag(tag) {
  const sha = git(['rev-list', '-n', '1', tag]);
  const subject = git(['log', '-1', '--format=%s', tag]);
  const date = git(['log', '-1', '--format=%ci', tag]);
  return { tag, sha, shortSha: sha.slice(0, 7), subject, date };
}

function printList() {
  const tags = listTags();
  if (!tags.length) {
    console.log('No prod-deploy-* tags found yet.');
    console.log('Run scripts/mark-deploy.js on main right after you confirm a deploy is');
    console.log('genuinely live, so a future rollback has a known-good target.');
    return;
  }
  console.log('Known production deploy points (oldest first):');
  tags.forEach((t) => {
    const d = describeTag(t);
    console.log('  ' + d.tag + '  (' + d.shortSha + ', ' + d.date + ') ' + d.subject);
  });
}

function resolveTarget(explicitTarget) {
  if (explicitTarget) {
    const sha = gitOrNull(['rev-parse', '--verify', explicitTarget + '^{commit}']);
    if (!sha) throw new Error('Could not resolve "' + explicitTarget + '" to a commit.');
    return { label: explicitTarget, sha };
  }
  const tags = listTags();
  if (tags.length < 2) {
    throw new Error(
      'Need at least 2 prod-deploy-* tags to pick a default rollback target (found ' + tags.length + ').\n' +
      'Pass --to <tag-or-sha> explicitly, or tag more deploys with scripts/mark-deploy.js first.'
    );
  }
  const prevTag = tags[tags.length - 2];
  return { label: prevTag, sha: git(['rev-list', '-n', '1', prevTag]) };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) { printList(); return; }

  const yes = args.includes('--yes');
  const toIdx = args.indexOf('--to');
  const explicitTarget = toIdx >= 0 ? args[toIdx + 1] : null;

  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main') {
    console.error('Refusing: current branch is "' + branch + '", not "main". Alcove Deploy only ever deploys main.');
    process.exit(1);
  }
  const status = git(['status', '--porcelain']);
  if (status) {
    console.error('Refusing: working tree is not clean:\n' + status);
    process.exit(1);
  }

  let target;
  try {
    target = resolveTarget(explicitTarget);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  const isAncestor = spawnSync('git', ['merge-base', '--is-ancestor', target.sha, 'HEAD'], { cwd: REPO_ROOT }).status === 0;
  if (!isAncestor) {
    console.error('Refusing: target ' + target.label + ' (' + target.sha.slice(0, 7) + ') is not an ancestor of the current HEAD.');
    console.error('This tool only rolls straight back along main\'s own history - it cannot roll "sideways".');
    process.exit(1);
  }

  const range = target.sha + '..HEAD';
  const commitsOut = git(['log', '--oneline', range]);
  const commits = commitsOut ? commitsOut.split('\n').filter(Boolean) : [];
  if (!commits.length) {
    console.log('HEAD is already at (or behind) ' + target.label + ' - nothing to roll back.');
    return;
  }

  console.log('Rollback target: ' + target.label + ' (' + target.sha.slice(0, 7) + ')');
  console.log('This would revert ' + commits.length + ' commit(s), newest first:');
  commits.forEach((c) => console.log('  ' + c));

  if (!yes) {
    console.log('');
    console.log('DRY RUN - nothing changed. Re-run with --yes to create the revert commit.');
    return;
  }

  console.log('');
  console.log('Creating revert commit...');
  try {
    git(['revert', '--no-commit', range]);
  } catch (err) {
    console.error('Revert hit a conflict - aborting cleanly, working tree left untouched.');
    gitOrNull(['revert', '--abort']);
    console.error('Automatic rollback is not safe here (the undo range overlaps later, unrelated edits).');
    console.error('This needs a manual revert/merge resolution - not something to force through automatically.');
    process.exit(1);
  }

  const targetSubject = git(['log', '-1', '--format=%s', target.sha]);
  const commitMsg =
    'Rollback: revert to ' + target.label + ' (' + target.sha.slice(0, 7) + ')\n\n' +
    'Undoes ' + commits.length + ' commit(s) back to "' + targetSubject + '".\n' +
    'Prepared by scripts/deploy-rollback.js - review before pushing.';
  git(['commit', '-m', commitMsg]);

  const newSha = git(['rev-parse', '--short', 'HEAD']);
  console.log('Created rollback commit ' + newSha + '.');
  console.log('');
  console.log('Remaining steps (manual, by design):');
  console.log('  1. Review the commit (git show HEAD / git diff ' + target.sha.slice(0, 7) + ' HEAD).');
  console.log('  2. git push origin main');
  console.log('  3. Click "Deploy now" for the Workforce-Intelligence project in the Alcove Deploy dashboard.');
  console.log('  4. Confirm the deploy log shows "HEAD is now at ' + newSha + '".');
  console.log('  5. Re-check the live site with real checks before considering the rollback done.');
}

main();
