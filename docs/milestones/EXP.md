# EXP brief: default exports, explicit re-exports and `export =` bind what the runtime has

**Status:** Done (2026-12-20, merged into `dev`)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** a worktree the planner creates from `dev` after this brief's commit.
**Decisions:** D-11, D-14, D-21, D-25, D-40, D-43, D-48 (rule 11), D-51, D-57, HD-17, HD-18, HD-19, HD-20, HD-21. Read each
entry in `docs/decisions-log.md` or `docs/hardening/decisions-log.md`.
**Read first:** `docs/process.md` (guardrail P6 and Verification), `docs/decisions.md`, this brief, the log entries
above, the I-16 to I-19 rows in `docs/issues.md`, `docs/milestones/BND-2.md` with its planner rulings, and in
`docs/architecture.md` the `src/symbol/` row (the export graph) and the `routes.ts` part of the emitter row.
Code: `src/symbol/exports.ts`, `src/engine/emitter/packagejs/routes.ts`, `src/engine/emitter/packagejs/publicNames.ts`,
`src/engine/phase/emitterPhase.ts` (`reexportsRendered`), the `dart:js_interop` backend's use of routes, `src/cli*.ts`
and `src/api/` (for a new option). Reproductions: `/tmp/bnd2-work/repro/` (read-only) and the real packages in
`/tmp/pjs-real/node_modules` (read-only).

## Outcome

Generated bindings for hls.js, chart.js, konva and jQuery bind what their browser builds actually provide: hls.js's
class is reachable when its script's global is the class itself, chart.js's entry library exports `Chart`, konva's entry
writes a library, and jQuery's `export = jQuery` resolves. Each is proven by running Dart against the real library, not
only by `dart analyze`.

## Items

| ID | Item |
|----|------|
| EXP-1 | **Default export under `--js-root` (I-16).** Today `export default X` under `--js-root R` binds `R.default`. Whether a script's global is the module object (then `R.default` is right) or the default export itself (hls.js: `window.Hls` is the class; konva's `Konva.default` getter is bound but undefined) cannot be read from the typings, so do not guess: add an explicit option, on the CLI and in the library API's options, that says the root's value is the default export, and keep today's binding without it. Choose its name and exact meaning, and write it as a proposed decision. Both targets. |
| EXP-2 | **Explicit re-exports win over star conflicts (I-17).** chart.js's `dist/types.d.ts` does `export * from './index.js'; export * from './types/index.js'; export { …, Chart, … } from './types/index.js'`, and the entry library hides those names, so it exports no `Chart`. TypeScript resolves an explicit `export { … } from` over an ambiguity between two `export *`; the export graph must too. Also find why `Interaction`, `layouts` and `registry` route to `Chart._default`, which the runtime does not have (the BND-2 implementer could not reproduce it synthetically; chart.js itself is the reproduction), and fix the class of routing that produced it. |
| EXP-3 | **A barrel whose only export is `export default X` writes its library (I-18).** konva's `lib/index.d.ts` is `import { Konva } from './_FullInternals'; export default Konva;` and no `index.dart` is written; the barrel rule never counts assignment records. |
| EXP-4 | **`export = X` where X is declared in a referenced file (I-19).** `@types/jquery/index.d.ts` says `export = jQuery;` with `jQuery` declared in files it reaches through `/// <reference path>`; TypeScript accepts it, the generator reports `MODULE_EXPORT_UNRESOLVED` and writes no entry library. Resolve the name the way the checker does. |
| EXP-5 | **Every site of each class (P6).** For each of EXP-1 to EXP-4, enumerate the related shapes (`export default` of a class, function, value, namespace or re-exported name; `export =` of a namespace, class or merged declaration, local or referenced; explicit re-exports against one or two stars, renamed, type-only) and say which were wrong and how each is handled now. |
| EXP-6 | **Tests and proof.** Synthetic fixtures for every shape EXP-5 found wrong, shown failing on the unchanged code, through the Dart gate in both targets. Then, for hls.js, chart.js, konva and jQuery at the versions in `docs/v2-real-packages.md`: generate, compile a small Dart program with dart2js and run it in headless Chrome (throwaway profile under `/tmp/exp-*`) against the library's real browser build, calling the main class or function, and show it working (before: failing). |
| EXP-7 | **Output that changes.** Every generated file that changes against `dev` is listed with its reason, for the gate corpora, conformance, parity and the 26 real packages in both targets (`pnpm real-packages --modules /tmp/pjs-real/node_modules --target <t> --out /tmp/exp-*`, before and after); 26 of 26 still compile in both. A parity file that changes goes into `test/api/parity-allowlist.json` with the cause `EXP (I-NN)`; a change to output that compiled with `1.1.1` must be the bug's own fix, each one listed. |
| EXP-8 | **Docs.** The I-16 to I-19 rows in `docs/issues.md`; `README.md` and the CLI help for the new option; `docs/v2-real-packages.md` where a package's flags change. Propose changelog lines and the decision wording; don't edit `CHANGELOG.md` or the decision log. |

## Allowed dependencies

None.

## Non-goals (binding)

- External-module augmentations (lodash's empty bindings): that is milestone L2.
- The bindings repository (BND-3 runs there now; read-only for you), the site, the version, `CHANGELOG.md`.
- No git operations that change state in the repository.

## Acceptance

1. The full gate in `docs/process.md` → Verification passes, plus `pnpm test:parity`, `pnpm test:browser` and
   `pnpm test:stress`.
2. The EXP-6 fixtures are shown failing on the unchanged code; the four libraries run in Chrome after the fix, with
   the commands and output in the report.
3. The EXP-5 enumeration and the EXP-7 list of changed files are in the report; 26 of 26 compile in both targets.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted; recorded as D-58 (`--root-is-default`) and D-59 (the export
rules). The four libraries run in Chrome against their real builds after the fix and failed before (hls.js at runtime,
chart.js, konva and jQuery at compile time); 26 of 26 compile in both targets; ten real-package libraries changed, each
listed. Deviations accepted: the alias rule applied uniformly, which also changed one ol and two three.js libraries
(they now bind their export-list names, which is the form the module namespace has); the option covers a namespace
default's members; `tools/realPackages.ts` runs hls.js and konva with the option. Merge conflicts in `docs/issues.md`
(WFX's I-12 to I-15 rows) and an import line in `test/dart/dart-gate.test.ts` were resolved by the planner. Follow-ups
outside this repository: the bindings repository can now offer hls.js, konva, jQuery and chart.js's entry; the Sort
race demo can import chart.js's entry.

## History
