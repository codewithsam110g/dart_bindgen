# Audit request: dart_bindgen 2.0.0 candidate at `7f6e6e8`

*Written by `/d3-audit request` (git-ignored). Run by a fresh Gemini 4 Neon session at `xhigh` as its own thread with
its own worktree, with no planner context, using the `audit` skill. This file carries what is specific to this audit. The
planner takes the result in with `/d3-audit intake` and verifies every finding independently.*

## What to audit

- **Commit:** `7f6e6e8` (`dev`, `package.json` still says `1.1.1`; the version bump and changelog date follow the
  audit). Your worktree is a checkout of it.
- **Kind:** release audit of everything since the published `1.1.1`: the delta `v1.1.1..7f6e6e8` (64 commits, 226
  files, about 14,500 lines added), read against the whole repository where the delta depends on it.
- **Finding-ID prefix:** `RC2` (`RC2-001`, …).
- **Intent sources:** `CLAUDE.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/decisions-log.md` (D-37 to D-61
  are new since `1.1.1`; read them in full, and the older entries they refine), `docs/hardening/decisions-log.md`,
  `docs/issues.md` (I-01 to I-21 and the RS rows), `docs/process.md`, the briefs and planner rulings in
  `docs/milestones/`, `docs/procedures/release.md`, `docs/v2-real-packages.md`, `README.md`, `CHANGELOG.md`. Treat
  documented invariants as requirements, challenge undocumented assumptions, and say separately where you think the
  *design* is wrong.
- **Out of scope:** `docs/history/legacy/` (exhibit, D-29), the third-party typings in `def_files/` (as inputs they are
  fine to use), the site and the bindings repositories, publishing.
- **Known, not to be re-raised:** open or deferred rows of `docs/issues.md` (I-21, the RS rows) and the Deferred or
  Accepted rows of `docs/hardening/findings.md`. Do say so if this release made one of them worse or if a deferral's
  trigger has already fired.

## Areas, by where the risk is

1. **Merging and identity:** interface-and-class merging (D-60, `src/engine/semantic/merge.ts`), one identity per file
   by real path (D-51, `src/resolution/identities.ts`), checker-inferred types (D-53,
   `src/engine/parser/type/inferred.ts`).
2. **Names and exports:** literal-named overloads (D-57, `src/engine/emitter/jsinterop/overloads.ts`, `overloadBase`),
   restatement per Dart name (D-50), export routing, `--root-is-default` and hide lists (D-58, D-59,
   `src/symbol/exports.ts`, `packagejs/routes.ts`, `packagejs/publicNames.ts`).
3. **`package:js` output that compiles** (D-44, D-48, D-49, D-61, `src/engine/emitter/packagejs/`): supertypes left out,
   widened bounds, renamed members. Is each loss real, named and commented, and is anything lost silently?
4. **The public API** (D-40, D-43, D-45, `src/api/`): the types and behaviour that `2.0.0` freezes under semver. What
   will be painful to change later, is undocumented, or behaves differently from what `README.md` promises? The browser
   entry must not need Node.
5. **Watch mode** (D-16, `src/watch.ts`): any edit sequence whose output or report differs from a cold build,
   especially across the new identity, inference, merging and overload code.
6. **The resolution report** (I-10) and the CLI on Windows (I-13).
7. **Release readiness:** what `npm pack` ships, `exports`, `types`, `engines` and `bin`, the changelog and "Upgrading
   to 2.0.0" against what actually changed, the parity allow-list (`test/api/parity-allowlist.json`: is every entry's
   cause true, does any hide a regression?), CI, D-04 (no AI attribution in code, comments or commit messages; model
   names in `docs/process.md` and briefs describe who did the work and are the owner's choice).

## Priorities

- **Wrong bindings that compile.** Dart that analyzes and compiles, then calls the wrong thing or reads `undefined` at
  runtime (D-14). This matters most. The last weeks found several of these only by running real libraries.
- **Silent loss.** A member, type or export dropped or degraded with no comment and no diagnostic (D-09, D-10, D-26).
- **Regressions from `1.1.1`** beyond what the changelog states.
- **Interactions between the new features,** which were built and tested in separate briefs: a merged type with
  literal-named overloads, restated members under a symlinked path, an inferred type inside a merged declaration, a
  default export of a merged class under `--root-is-default`, any of these edited in watch mode.
- **Tests that would not fail:** new tests or allow-list entries that pass without proving their claim.

## How it is run

The `audit` skill is the method: its passes, rules, labels, finding format, deliverables and closing steps apply as
written. This file only says what is specific to this audit. Where they touch:

- **Folder:** this one, `audit/04-release-7f6e6e8/`, in the main checkout, although you read
  and run the code in your own worktree. Do not create an `audit/` folder in the worktree.
- **This request** is kept; append to it. The owner's words are at the end, verbatim.
- **Plan:** write `01_PLAN.md` with the coverage denominator, then go on without waiting: the planner has approved the
  scope above. If you think the scope or premise is wrong, say so at the top of the plan and continue with what holds.
- **Pass order** is the skill's. The areas and priorities above say where to spend the most effort inside the passes.
- **Try to break it, not only read it:** small `.d.ts` inputs of your own through both targets, `dart analyze`, dart2js
  and, where the claim is about runtime, headless Chrome or Node.
- **No subagents.** Say in the method section whether your session had memory on.
- After this audit, a separate fresh session verifies it with the `audit-verify` skill. Do not verify your own findings
  in `verification/`.

## Constraints

- Read-only on tracked files, git state and every remote. Nothing is published or filed upstream.
- Build outputs, logs and reproductions stay in the audit folder or under `/tmp/audit04-*`.
- Data: public typings and synthetic inputs only.

---

## The user's request (verbatim, 2026-12-25)

> lets do one thing, using d3 audit handoff make a message and setup that accordingly and then start a delegate task
> with neon high/xhigh as the cross audit agent and then manage that audit agent as needed and for that give it its own
> worktree and on parallel continue on other things as needed

> no i have stopped the audit agent due to an issue where first make it so that it also has audit and audit-verify skills
> available to gemini/agy and then when you handover the audit you have to make sure it will invoke that skill

(Effect on scope: none. The first run was stopped before it wrote anything; this run uses the `audit` skill.)


---

## Audit run invocation (verbatim, 2026-12-25)

- **Commit:** `7f6e6e8` (`7f6e6e8` verified via `git rev-parse --short HEAD`)
- **Branch:** `t3/audit-04-2-0-0-release-audit-audit-skill` (isolated worktree at `7f6e6e8`, matching `origin/dev` and `dev`)
- **Working-tree state:** clean (`git status --short` empty); `audit/` confirmed git-ignored in both main checkout and worktree.
- **Session memory:** off (fresh session; no project memory loaded; no subagents used).

> /audit Run the release audit described in audit/04-release-7f6e6e8/00_REQUEST.md
>
> FIRST STEP, before anything else: load the `audit` skill (<skills>/audit/SKILL.md). If the slash command above did not load it, open that file yourself and read all of it. It is your method for this whole task. If you cannot load it, stop and say so; do not audit without it. Begin `01_PLAN.md` with a line naming the skill file you loaded and its five passes in order, so the planner can see it was used.
>
> SECOND STEP: read the request file above in full. It gives the scope, the priorities, the constraints and where it adapts the skill to this run (the folder, the pre-approved plan, no subagents). Then carry out the skill's steps 0 to "When done".
>
> You are the independent outside auditor for the 2.0.0 candidate of dart_bindgen, a TypeScript `.d.ts` to Dart JS-interop binding generator (the checkout folder is named `dartify`). You had no part in building it: be sceptical of the code, the tests and the docs alike.
>
> Where to work:
> - Your working directory is your own git worktree at commit `7f6e6e8`. Check `git rev-parse --short HEAD` first; if it differs, stop and say so. Read and run the code there. Do not modify tracked files and do no git operation that changes state.
> - Write everything the skill asks for into audit/04-release-7f6e6e8/ (git-ignored). That folder and /tmp/audit04-* are the only places outside your worktree you may write to. An earlier audit is in audit/03-release-62f9beb/; its findings are already handled, do not copy its conclusions.
>
> Setup: `pnpm install --frozen-lockfile` in your worktree. Dart 3.13.5, Node and headless Chrome are installed. Run the CLI from source with `pnpm dev -d <file> -o <dir> --target <js_interop|package:js>`; `CLAUDE.md` lists every command. The 26 real npm packages are installed, pinned, in <the pinned 26 packages> (read-only; use the /private/tmp spelling unless you are testing symlinked paths). The published 1.1.1 is at `node_modules/dart_bindgen_1_1_1/dist/cli.js`, so you can compare old and new output on the same input.
>
> Machine rules:
> - `ls` can hang in this shell: use `command ls` or `find`.
> - Stop only processes you started, by PID. At most three background processes at once, all stopped before you finish. Chrome headless only, with a throwaway profile under /tmp/audit04-*; no other browser, no GUI, no desktop screenshots.
> - Other work is running on this machine. Run the expensive tiers (`test:stress`, `test:parity`, `real-packages`) only when a finding needs them; the full gate already passed on this code.
> - Nothing is published, filed upstream or sent anywhere.
> - You are not resumed when a background command finishes: wait for its result inside your turn. Save findings to the audit folder as you go, so nothing is lost if the run is interrupted. End your turn only when every deliverable the skill lists is written.
>
> Finish with the skill's "When done" report, plus: the skill file you used, your release recommendation, each critical and high finding in one line with its reproduction command, and what you did not cover.

(Effect on scope: none; clarifies environment paths, setup and final summary additions.)
