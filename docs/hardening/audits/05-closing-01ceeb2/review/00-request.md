# Audit request: closing audit of the 2.0.0 fixes at `01ceeb2`

*Written by `/d3-audit request` (git-ignored). Run by a fresh Gemini 4 Neon session at `xhigh` as its own thread with its
own worktree, using the `audit` skill (kind `closing`). The planner takes it in with `/d3-audit intake`.*

## What to audit

- **Commit:** `01ceeb2` (`dev`), the 2.0.0 release candidate: `package.json` says `2.0.0`; only the changelog's date is
  still missing. Your worktree is a checkout of it.
- **Kind:** closing audit of the round that followed audit 04. In `docs/hardening/findings.md`, check every row
  `RC2-001` to `RC2-024`, `VFY-003` and `VFY-004`, all marked `Fixed (HG-9)`, `(HG-10)` or `(HG-11)`: is the fix real, tested and
  complete? Then look for what the fixes broke.
- **Code to concentrate on:** `git diff 7f6e6e8..01ceeb2 -- src` (three briefs written in parallel and merged by the
  planner), above all where they meet: `src/engine/emitter/packagejs/` and `src/engine/emitter/jsinterop/`,
  `src/engine/semantic/merge.ts`, `src/engine/semantic/identity.ts`, `src/watch.ts`,
  `src/engine/phase/symbolGeneration.ts`, `src/api/`.
- **Finding-ID prefix:** `CL5` (`CL5-001`, …).
- **Intent sources:** the findings' full text and the planner's verdicts in
  `docs/hardening/audits/04-release-7f6e6e8/`; the briefs and rulings `docs/hardening/milestones/HG-9.md`, `HG-10.md`,
  `HG-11.md`; the new decisions D-62, D-63, D-64 and HD-30 and the ones they refine; `README.md` and `CHANGELOG.md`.
- **Known, not to be re-raised:** open or deferred rows of `docs/issues.md` (I-21 to I-24 and the RS rows) and the Deferred
  or Accepted rows of the register. Say so if a fix made one worse or a deferral's trigger has fired.
- **Out of scope:** `docs/history/legacy/`, third-party typings as code, the site and bindings repositories, publishing.

## Priorities

1. **A fix that only covers the reported input.** For each finding, write a variation of your own (another member kind,
   one more level, the other output, across two files, in watch mode) and see whether it holds.
2. **Regressions against `7f6e6e8` and `1.1.1`:** output that compiled and no longer does, a name that disappeared or
   changed, a member silently lost, a watch result that differs from a cold build.
3. **Wrong bindings that compile.** Where a claim is about runtime, run it (dart2js with Node or headless Chrome).
4. **Tests and allow-list entries that would pass without the fix.**
5. **Whether 2.0.0 can ship:** the packed package, the changelog and "Upgrading to 2.0.0" against what the code does.

## How it is run

The `audit` skill is the method. Where this run adapts it:

- **Folder:** this one, in the main checkout, although you read and run the code in your own worktree. Do not create an
  `audit/` folder in the worktree. Keep this request and append to it.
- **Plan:** write `01_PLAN.md` with the coverage denominator, then go on without waiting; the scope is approved.
- **No subagents.** Say in the method section whether your session had memory on.
- `MASTER.md` begins with a table of the 26 rows: fixed, incomplete or not fixed, with your own evidence for each, and ends
  with a clear recommendation: ship, ship after named fixes, or do not ship.
- Judge severity by what ordinary use of real typings reaches, and say whether each new finding is a regression, an
  incomplete fix, or older than this round.

## Constraints

- Read-only on tracked files, git state and every remote. Nothing is published or filed upstream.
- Outputs and reproductions stay in this folder or under `/tmp/audit05-*`. Public typings and synthetic inputs only.

---

## The user's request (verbatim, 2026-12-25)

> yes on both and i will do the secrets just before launch

(In answer to the planner: "Is a closing audit after the fixes OK in place of `audit-verify` now?")


---

## Launch instructions (verbatim, 2026-12-25)

**Commit:** `01ceeb25374220482fc3bcb4c612341e5802ae30` (`01ceeb2`)
**Branch:** `t3/audit-05-closing-audit-of-the-2-0-0` (at `dev` / `origin/dev`)
**Working tree:** clean (`git status --short` empty; `audit/` confirmed git-ignored in both worktree and main checkout)

> /audit Run the closing audit described in audit/05-closing-01ceeb2/00_REQUEST.md
>
> FIRST STEP, before anything else: load the `audit` skill (<skills>/audit/SKILL.md). If the slash command above did not load it, open that file yourself and read all of it. It is your method; its section "Closing audit" applies. If you cannot load it, stop and say so. Begin `01_PLAN.md` with a line naming the skill file you loaded and its five passes in order.
>
> SECOND STEP: read the request file above in full, then carry out the skill's steps 0 to "When done".
>
> You are an independent outside auditor. You did not write the code, the fixes or the earlier audit; trust none of them. The project is dart_bindgen, a TypeScript `.d.ts` to Dart JS-interop binding generator (the checkout folder is `dartify`).
>
> Where to work:
> - Your working directory is your own git worktree. `git rev-parse --short HEAD` must print `01ceeb2`; if it differs, stop and say so. Do not modify tracked files and do no git operation that changes state.
> - Write everything into audit/05-closing-01ceeb2/ (git-ignored). That folder and /tmp/audit05-* are the only places outside your worktree you may write to. The earlier audit's reproductions are in audit/04-release-7f6e6e8/repro/ (read-only).
>
> Setup: `pnpm install --frozen-lockfile` in your worktree. Dart 3.13.5, Node and headless Chrome are installed. CLI from source: `pnpm dev -d <file> -o <dir> --target <js_interop|package:js>`; `CLAUDE.md` lists every command. For comparisons: published 1.1.1 is at `node_modules/dart_bindgen_1_1_1/dist/cli.js`, and `git archive 7f6e6e8` into /tmp/audit05-old gives the code before the fixes. The 26 real packages are in <real-packages> (read-only).
>
> Machine rules: `ls` can hang, use `command ls` or `find`. Stop only processes you started, by PID; at most three in the background, none left at the end. Headless Chrome only, with a throwaway profile under /tmp/audit05-*. No GUI, no desktop screenshots. Other work runs on this machine: run `test:stress`, `test:parity` and `real-packages` only when a finding needs them, because the full gate passed on this code. Nothing is published, filed or sent anywhere. You are not resumed when a background command finishes: wait inside your turn, and save findings as you go. End your turn only when every deliverable is written.
>
> Finish with the skill's "When done" report, plus: the skill file you used, the 26-row result, your recommendation, each critical and high finding in one line with its reproduction command, and what you did not cover.
