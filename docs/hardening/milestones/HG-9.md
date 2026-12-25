# HG-9 brief: names, exports and merged types say what the runtime has

**Status:** Done (2026-12-25, merged into `dev`)
**Implementer:** Opus 5.6 at low effort, as its own thread.
**Branch:** a worktree created from `dev` after this brief's commit. HG-9, HG-10 and HG-11 run at the same time.
**Decisions:** D-11, D-14, D-34, D-50, D-57, D-58, D-59, D-60, **HD-30**.
**Read first:** `docs/process.md` (guardrail P6 and Verification), `docs/decisions.md`, this brief, the log entries above,
[the verification](../audits/04-release-7f6e6e8/verification.md) and each finding's full text in
[findings](../audits/04-release-7f6e6e8/review/findings.md). Code: `src/symbol/exports.ts`, `packagejs/routes.ts`, `packagejs/publicNames.ts`, `packagejs/index.ts` (`explicitExportOrigins`, `resolveExports`), `jsinterop/overloads.ts`, `jsinterop/declarations.ts` (D-50), `src/engine/semantic/merge.ts`, `src/engine/semantic/keywords.ts`.

## Outcome

Every name a generated library exports exists, can be called, and binds what the runtime has, whatever way the typings export it. The names chosen here freeze at `2.0.0`.

## Items

| ID | Item |
|----|------|
| HG9-1 | **One source for a library's Dart names (RC2-002, RC2-003, RC2-004).** The three share a cause: barrels and hide lists work from other names than the ones the declaring library emits (numbered instead of literal overload names, the first facet only, TypeScript names). Give them one answer to "which Dart names does this declaration have in this output" and use it in every place that writes `show`, `hide` or an alias, in both backends. A renamed re-export of literal overloads (`export { on as listen }`) gets literal names too (`listen_click`). |
| HG9-2 | **The shortest route wins under `--root-is-default` (RC2-001, high).** A class exported both by name and as default binds the root. Prove it at runtime with a class exported both ways. |
| HG9-3 | **Literal names (RC2-005, RC2-018).** A literal name never equals the type's own name. A position where every literal is the same does not distinguish: move on to the next position, as D-57 says. |
| HG9-4 | **Inherited names compared as Dart names (RC2-006),** across JavaScript keys, as D-50 states. |
| HG9-5 | **Merging (RC2-007, high).** A static and an instance member of one name are different members, and an explicit `public` equals none. Check every other difference between the two halves that TypeScript ignores. |
| HG9-6 | **Exported overloads with a leading underscore in `package:js` output (VFY-003, HD-30)** become `JS$_fn_1`, `JS$_fn_2`. No other underscore name changes in either output. |
| HG9-7 | **Tests.** Every fix starts from its reproduction, turned into a fixture or unit test and shown failing on the unchanged code. A consumer that uses the output is part of the test where the defect only shows there. Dart gate in both outputs. |
| HG9-8 | **Every site of the class (P6).** For each finding, name the other places where the same mistake could be and say what you found there. |
| HG9-9 | **Output that changes.** List every generated file that changes against `dev`, with the finding that changed it: gate corpora, conformance, parity, the 26 real packages in both outputs. 26 of 26 still compile. A parity file that changes goes into `test/api/parity-allowlist.json` with the finding's ID as its cause. |
| HG9-10 | **Registers.** The findings' rows in `docs/hardening/findings.md` (`Fixed (HG-9)`). Propose changelog lines and any decision; edit neither the changelog nor a decision log. |

A finding's suggested fix is the auditor's idea, not an instruction. If you find a better root cause, fix that and say so.
If a finding turns out to be wrong, show it.

## Allowed dependencies

None.

## Non-goals (binding)

- The findings of the other two briefs, and their files: the kind, bound and override rules in `packagejs/declarations.ts` and `packagejs/types.ts` (HG-10); `src/watch.ts`, `src/api/`, `src/paths.ts`, `src/resolution/`, `src/engine/parser/type/inferred.ts`, dependencies and docs outside the registers (HG-11).
- The version, `CHANGELOG.md`, the site and the bindings repository. No git operations that change state.

## Acceptance

1. Every item is done, with its test failing before and passing after.
2. The full gate in `docs/process.md`, plus `pnpm test:parity`, `pnpm test:browser` and `pnpm test:stress`.
3. The P6 list and the list of changed output files are in the report; 26 of 26 packages compile in both outputs.

## Planner rulings

**2026-12-25, review of the report (Opus 5.6).** Accepted. Planner checks: the auditor's reproductions for all eight
findings pass in both outputs; on the 26 packages no name left any `show` list, 138 were added, and none is listed that the
file does not declare; the source of routing, merging and export lists read. Issue 1 confirmed: the barrel uses the
declaring library's `$fn_1`. Extensions, statics and that name are D-62. Issue 2 is I-22, open and not blocking: no known
typings have the shape. Issue 3 (a merge across an imported alias stays refused, with its diagnostic) follows from D-16.

## History
