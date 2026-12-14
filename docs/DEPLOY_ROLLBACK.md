# Deploy + Rollback Plan (Alcove Deploy)

Covers the whole app, not just Attendance & Payroll (for the AP feature's
own, narrower rollback note - plain revert, no data cleanup needed, since
it's fully additive - see `docs/attendance-payroll/DEPLOY_NOTES.md`'s own
"Rollback" section).

## How deploy actually works here (recap, see CLAUDE.md "Deployment")

Production runs on **Alcove Deploy** (Docker + Caddy + Express) - an
internal platform with **no public API and no CLI access from this
environment**. Deploying is always a two-step human action:

1. `git push origin main`
2. Click "Deploy now" for the Workforce-Intelligence project in the
   Alcove Deploy dashboard.

A push alone is **not** a deploy. The dashboard's own deploy log shows
`HEAD is now at <commit>` once it completes - that's the only reliable
confirmation a given commit is actually live. Alcove Deploy uses a
blue/green model (two instances, switched over) - worth checking whether
its own dashboard offers an instant "redeploy previous" option before
reaching for anything below; if it does, that is the fastest path for an
in-progress incident. This plan exists as the guaranteed fallback when it
doesn't, or when the previous deploy point needs to be a specific older
commit rather than just "one step back."

Claude has no direct access to the server, its logs, or the dashboard -
everything below works from the git history alone.

## One-command rollback

Two small scripts, both pure `git` plumbing, no new dependency:

- **`scripts/mark-deploy.js`** - run once, right after you've verified
  (via the deploy log + a real check of the live site) that a commit is
  genuinely live. Tags that commit `prod-deploy-<timestamp>-<shortsha>`.
  Never pushes the tag itself - prints the one command to do that.

- **`scripts/deploy-rollback.js`** - the actual rollback tool.
  - `node scripts/deploy-rollback.js --list` - shows known deploy points.
  - `node scripts/deploy-rollback.js` - **dry run** (default), shows what
    would be reverted. Changes nothing.
  - `node scripts/deploy-rollback.js --to <tag-or-sha>` - dry run against
    an explicit target instead of the default (the previous `prod-deploy-*`
    tag).
  - `node scripts/deploy-rollback.js --yes` - the one command: creates a
    single `git revert` commit on `main` undoing everything back to the
    target. Never force-pushes, never resets history, never pushes
    anything itself - aborts cleanly with no partial state on any
    conflict (not something to force through automatically).

After `--yes` succeeds, the script prints the remaining steps, which are
deliberately manual (both by platform limitation and by this project's
own hard rule - never push or deploy without explicit instruction):

1. Review the commit.
2. `git push origin main`
3. Click "Deploy now" in the Alcove Deploy dashboard.
4. Confirm the deploy log shows the new commit.
5. Re-check the live site with real checks.

## Day-to-day workflow

- After every deploy you confirm is live: `node scripts/mark-deploy.js`,
  then `git push origin <the tag it prints>`. Costs one command, and is
  what makes a later rollback a one-command operation instead of having
  to dig through `git log` under pressure to find the right commit.
- If a deploy turns out bad: `node scripts/deploy-rollback.js` (dry run,
  confirm the commit list looks right) then `node scripts/deploy-rollback.js --yes`,
  then the 4 manual steps above.
- First-time use (no tags yet): pass `--to <sha>` explicitly - pick the
  last commit you're confident was good from `git log --oneline origin/main`.

## Why a revert commit, not a hard reset / force-push

A `git revert` is a new, forward-moving commit - it preserves history,
never rewrites anything already pushed, and is safe to push normally.
Resetting `main` back to an older commit and force-pushing would rewrite
shared history (this project's own hard rule: destructive git operations
need explicit instruction every time, never a default) and risks silently
discarding commits anyone else based work on in the meantime. The one-
time cost is that a *second* bad deploy reusing the same broken code
after a revert would need its own new revert, rather than the history
simply not existing - an acceptable tradeoff for never touching shared
history by default.

## Env vars and data are NOT handled by this tool

`deploy-rollback.js` only touches application code (what's in git). It
does not and cannot:

- Revert environment variables changed in the Alcove Deploy dashboard
  (Claude cannot read or write that dashboard at all - env var changes
  for a rollback must be done by hand, by whoever manages the dashboard).
- Revert data changes in the KV/Upstash store or MySQL (`pilot_ap_*`/`ap_*`
  tables) - those need their own backup/restore step if a bad deploy
  wrote bad data, independent of rolling the code back.

If a rollback needs an env var reverted too (e.g. a new required var the
old code doesn't expect to find at all, or doesn't expect to be absent),
say so explicitly when asking for the rollback - the script has no way to
know that on its own.
