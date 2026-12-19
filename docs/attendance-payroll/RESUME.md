# Resume prompt

The Owner will paste this file's name or say "RESUME.md follow koro" at the
start of a fresh session (after an account switch due to the 5-hour rate
limit). Follow these steps in order:

1. Read `docs/attendance-payroll/HANDOVER-REQUIREMENTS.md` in full (the
   standing rules and specs) and `docs/attendance-payroll/SESSION-STATE.md`
   in full (the live, moment-to-moment picture — branches, agents, pending
   decisions, open bugs).
2. Ground-truth the real repo state yourself — do not trust the files alone,
   they may be slightly stale if the previous session was cut off mid-write:
   - `git status` + `git log -1 --oneline` in the main repo.
   - `git worktree list`, then `git status`/`git log --oneline -3` inside
     each worktree `SESSION-STATE.md` lists as active.
   - `git tag -l "pilot-candidate-*" --format='%(refname:short) -> %(objectname:short)'`
   - Check for any currently-running node processes / listening ports
     (`ps -W | grep node.exe`, `netstat -ano | grep LISTENING`) — identify
     what each one actually is before assuming it's safe to leave running or
     kill; **never touch anything on port 3000** (the Owner's own dev
     server).
   - Check `ListAgents` for any still-reachable background agents (an agent
     rate-limited mid-task may or may not still be listed — if not listed,
     resuming it via `SendMessage` to its known name/id still works, per
     `SESSION-STATE.md`'s own guidance; don't spawn a duplicate fresh agent
     for work that's already in progress).
3. Resume each agent listed as "rate-limited, waiting" or continue any work
   `SESSION-STATE.md` marks as the coordinating session's own next step —
   using the exact agent name/id given, so each one resumes with its full
   prior context intact rather than starting fresh.
4. **Before making any change**, give the Owner a short status table: one
   row per workstream (A&P Native, Manager Panel, ESS PWA polish, deploy
   runbook), each with status + what you're about to do next. Wait for
   anything that looks like it needs his explicit input (per
   `SESSION-STATE.md`'s "Pending Owner decisions" section) before touching
   that specific piece — but it's fine to resume agents/continue
   already-approved work in parallel while waiting.

Standing rules throughout: push/deploy = Owner's own action only; never
touch port 3000; no secrets anywhere; real SQL work only against `test_ap_`
unless the Owner has explicitly pre-approved a specific `pilot_ap_` action
(and even then, only the coordinating session executes it, never an agent);
only ONE full project gate/heavy job running at a time across everything;
never weaken a test assertion to paper over flakiness; one logical commit
per item, `WIP:`-prefixed commits at least every 30 minutes of work, each
agent keeps its own `docs/agents/<branch>.md` progress note. Full detail on
all of this is in `HANDOVER-REQUIREMENTS.md` — this file is just the
bootstrap sequence, not a restatement of the rules.
