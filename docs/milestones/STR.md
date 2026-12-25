# STR brief: the stress tier covers `dart:js_interop` output

**Status:** Done (2026-12-20, merged into `dev`)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** a worktree the planner creates from `dev` after this brief's commit.
**Decisions:** D-14, D-26, D-27, D-34, D-35, D-43, D-50. Read each entry in `docs/decisions-log.md` (`### D-NN`).
**Read first:** `docs/process.md` (Verification, the stress tier and its gate counts), `docs/decisions.md`, this
brief, the log entries above, the API-3 brief's planner rulings (`docs/milestones/API-3.md`, Proposal 1).
Code: `test/stress.test.ts`, `src/transpiler.ts` (`transpileFromString`), `src/engine/emitter/jsinterop/`.

## Outcome

`pnpm test:stress` checks that every file of the 1,729-file corpus survives in both outputs, so a crash or an emit
error in the default output (`dart:js_interop`, D-43) is caught the way `package:js` ones already are.

## Items

| ID | Item |
|----|------|
| STR-1 | **Both targets.** The stress tier runs every file in `package:js` and in `dart:js_interop` output, with the same assertions for each (no throw, no non-TypeScript generation or emission error, no emit-error marker, no `EMIT_ERROR`), and counts the backend notes by code per target. `package:js` results stay exactly as today. Keep the tier's runtime reasonable; report it. |
| STR-2 | **Measure first.** Run the corpus in `dart:js_interop` output on the unchanged code before changing any expectation. If any file throws, returns an error or leaves a marker, stop there and report each one with a minimal reproduction and its root cause where you can find it, as proposed issues; do not fix the backend in this brief, and do not make the test tolerate them. The planner rules before you continue. |
| STR-3 | **Docs.** If the corpus is clean: the stress tier's description in `docs/process.md` (Verification, test tiers) says it covers both targets, and its gate-count line gives the `dart:js_interop` figures (files, empty outputs, notes by code). Propose changelog lines only if something user-visible changed; don't edit `CHANGELOG.md`. |

## Allowed dependencies

None.

## Non-goals (binding)

- Any change to generated output or to `src/`, unless the planner rules otherwise after STR-2.
- Running `dart analyze` over the corpus (too slow for one file at a time; the Dart gate and the real packages cover
  analysis).
- I-04, I-10, the site, the version, `CHANGELOG.md`.
- No git operations that change state in the repository.

## Acceptance

1. `pnpm test:stress` passes and covers both targets; `pnpm exec tsc --noEmit` and `pnpm test` pass.
2. The report gives, per target: files, empty outputs, notes by code, runtime; and every failure STR-2 found, if any.

## Planner rulings

**2026-12-20, review of the report (status `done`, Qwen4).** Accepted. STR-2 found the corpus clean in `dart:js_interop`
output (1,744 files: 0 throws, 0 non-TypeScript errors, 0 markers, 0 `EMIT_ERROR`; 728 empty outputs, 3,132 notes),
so STR-1 and STR-3 went ahead. Planner check: the `test/stress.test.ts` diff moves the body into `runCorpus(target)`
with the `package:js` assertions unchanged. Deviations accepted (`[target]` prefixes, no file count in the test header,
runtimes from the measurement harness). The implementer's CA-21 note is right: the recorded corpus size (1,729) and the
`package:js` note counts were stale before this brief; the planner fixed the other stale mentions at the merge
(`CLAUDE.md`, `docs/architecture.md`, the data line in `docs/process.md`). The merged tree is gated in full.

## History
