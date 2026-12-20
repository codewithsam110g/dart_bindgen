# PJS brief: `package:js` output that works (D-44)

**Status:** Done (2026-12-20, merged into `dev`; implementer A's build)
**Implementer:** a head-to-head. Two implementers build this brief independently from the same commit, in separate
worktrees: (A) a fresh `implementer` (Sonnet 5.5, its agent default) and (B) a fresh agent on Qwen4 35B-A3B (local,
through OpenCode). They do not coordinate. The planner reviews both against the same acceptance and merges one.
**Branch:** one worktree per implementer, created by the planner from `dev` after this brief's commit.
**Decisions:** **D-44**, **D-48** (the Phase A rulings), D-43, D-31, D-35 (the `dart:js_interop` precedent), D-09, D-10, D-11, D-24, D-26, D-27, D-14,
D-05 (superseded by D-43). Read each entry in `docs/decisions-log.md` (`### D-NN`).
**Read first:** `docs/process.md`, `docs/decisions.md` (the active index), this brief, the log entries above,
`docs/v2-real-packages.md` (all of it, especially "The `package:js` output on these packages"), `docs/architecture.md`
(the `emitter/packagejs/` row and "Data and control flow"), `README.md` ("Coming from js_facade_gen" and "Known
limitations (`package:js`)").
Code: `src/engine/emitter/packagejs/**` (the work lives here), `src/engine/semantic/**` only where a naming or heritage
rule belongs to the linker (say why), `tools/realPackages.ts` (the measuring instrument), `test/conformance/`,
`test/dart/`, `test/api/parity.test.ts`, `def_files/synthetic/`.

## Outcome

`package:js` output compiles with dart2js and has no analyzer errors for the same real libraries as `dart:js_interop`
output does, and a project coming from js_facade_gen still finds the classes, members and names it already calls.
`dart:js_interop` output does not change.

## The measurement (shared by both implementers)

- The 26 packages are installed, pinned to the versions in `docs/v2-real-packages.md`, in `/tmp/pjs-real/node_modules`.
  It is shared and read-only: do not install into it or change it.
- Measure with `pnpm real-packages --modules /tmp/pjs-real/node_modules --out /tmp/<your-name>-real --target package:js`
  (and `--target js_interop` for the no-change check). Use your own `--out` directory.
- Baseline on `dev` at `bb9a917` (Dart 3.13.5, 2026-12-20; results in `/tmp/pjs-baseline/results.json`): 9 of 26
  compile with zero analyzer errors (h3-js, @types/leaflet, @types/lodash, dayjs, marked, highlight.js, @types/jquery,
  @types/matter-js, cesium); 1,617 analyzer errors in all, led by `DUPLICATE_DEFINITION` 405,
  `INVALID_USE_OF_COVARIANT_IN_EXTENSION` 333, `INVALID_OVERRIDE` 240, `CONFLICTING_METHOD_AND_FIELD` 221 and
  `TYPE_ARGUMENT_NOT_MATCHING_BOUNDS` 145. (The recorded run in `docs/v2-real-packages.md`, Dart 3.13.7, had 1,592.)
  Compare your results with this baseline, measured on the same Dart SDK.

## Phase A: diagnose (stop and report at its end)

| ID | Item |
|----|------|
| PJS-1 | **Root causes, not error codes.** Classify every `package:js` analyzer error across the 26 packages by root cause (guardrail P6: one error code can hide several causes, and one cause can produce several codes). For each cause give the TypeScript shape that triggers it, the Dart rule it breaks, the packages and error counts it accounts for, and a minimal reproduction. |
| PJS-2 | **A fix plan.** For each cause, the smallest change that satisfies Dart's rule while keeping js_facade_gen's shape (see the constraints below), and what it changes in the output of packages that compile today. Every policy that changes the output for a class of shapes is written as a proposed decision (wording and reason), as D-35 did for `dart:js_interop` output. |

Report at the end of Phase A, then wait. The planner compares both plans and rules on the proposed decisions before
Phase B starts.

## Phase B: fix

| ID | Item |
|----|------|
| PJS-3 | **The fixes,** as ruled on after Phase A, so that all 26 packages compile with dart2js and have zero analyzer errors in `package:js` output. |
| PJS-4 | **A fixture per root cause.** A small synthetic input under `def_files/synthetic/` that reproduces each cause, shown failing `dart analyze` (or dart2js) before the fix and passing after, added to the Dart gate so it stays fixed. Where a fix changes how a call is dispatched at run time, extend `def_files/synthetic/runtime/` (CLAUDE.md). |
| PJS-5 | **Parity with `1.1.1`, made explicit.** `pnpm test:parity` compares with `1.1.1`. `dart:js_interop` output stays byte-identical (with the D-42 mapping). For `package:js` output, every file that now differs from `1.1.1` is listed in a reviewed allow-list (path and root cause) that the parity tier reads; an unlisted difference still fails. |
| PJS-6 | **Docs.** Re-measure and rewrite the `package:js` section of `docs/v2-real-packages.md`; update README "Known limitations (`package:js`)" and "Coming from js_facade_gen" (what changed for users); the `emitter/packagejs/` row of `docs/architecture.md`; `docs/issues.md` for any limitation that remains. Propose changelog lines; don't edit `CHANGELOG.md`. |

## Constraints (binding, both phases)

- **js_facade_gen's shape stays.** A class, member, parameter or name that a user calls today keeps its name and its
  signature unless Dart forbids it. When a change is forced, prefer the one that keeps existing call sites compiling
  (for example widening a parameter type) over renaming, and renaming over leaving something out.
- **Nothing silent** (D-09, D-10): anything renamed, widened or left out gets a named diagnostic and a doc comment in
  the output that says what the TypeScript declared.
- **Reuse the existing machinery:** the override machinery (D-24) and, where Dart's rule is the same, D-35's policies
  for `dart:js_interop` output; say where `package:js` needs different handling and why.
- **`dart:js_interop` output does not change,** byte for byte, on every corpus and on the 26 packages; show how you
  checked.
- **Gate corpora:** `package:js` output of h3, Leaflet, three.js (`def_files/three`), S5, the synthetic and legacy
  fixtures may change only where a fix requires it; list every changed file with its cause. The h3 golden (63/63)
  holds. In the conformance ledger (D-27), every case whose status changes is listed with the reason; a parity case
  may stop matching only where Dart forbids js_facade_gen's output.

## Allowed dependencies

None new.

## Non-goals (binding)

- Any change to `dart:js_interop` output, the default target, the library API or the CLI.
- Restyling `package:js` output that compiles today.
- No git operations; leave everything uncommitted.

## Acceptance

1. Phase A: the root-cause table (PJS-1) and the fix plan with proposed decisions (PJS-2).
2. The full gate in `docs/process.md` → Verification passes, plus `pnpm test:parity` (with the PJS-5 allow-list) and
   `pnpm test:browser`.
3. `pnpm real-packages --target package:js` on `/tmp/pjs-real`: 26 of 26 compile with dart2js and zero analyzer errors.
   If some cannot, report `partial` with each remaining cause and why it cannot be fixed within D-44.
4. `dart:js_interop` output byte-identical before and after, on every corpus and on the 26 packages.
5. Every root cause has a fixture shown failing before its fix.

## Planner rulings

**2026-12-20, Phase A compared (both implementers).** Both reproduced the baseline exactly (9/26, 1,617 errors, Dart
3.13.5). B (Qwen4) classified all 1,617 errors into 19 causes with 21 reproductions and estimated 26/26 without a
prototype; it finished more than 24 minutes earlier. A (Sonnet 5.5) named 13 causes, some with approximate counts, and
backed its plan with a prototype (1,617 → 241 errors, 9 → 12 compiling, the 9 compiling packages byte-identical,
parity 73/73); it estimated 24/26 (22 to 26), with pixi.js the doubt. Planner checks: B's reproduction of the
`covariant`-in-extension cause reruns as claimed; B's "Leaflet prefixes untouched" was true for the real-package
output (prefix `index`) but the gate's Leaflet input has a `geojson` prefix and `geojson` parameters, so A's measured
parity failure under blanket strict prefixes stands; B's finding on initialized members (`I-04`) and A's on kind-blind
overrides (`I-05`) are both confirmed and registered. The rulings, taking the better rule from each plan, are D-48:
A's fixes for `covariant` in extensions, bounds and import prefixes; B's rule for structural-conformance edges (keep
them, with A's optionality rule only as the fallback), Array heritage and members a supertype requires. Both
implementers continue to Phase B under D-48 in their own worktrees. `I-04`'s root fix (asking the checker for an
initialized member's type) changes `dart:js_interop` output and is out of scope; D-48 rule 9 handles its consequence.

**2026-12-20, Phase B compared (both implementers).** A (Sonnet 5.5) is merged; B (Qwen4) is not. Measured on the
pinned packages: A compiles 26 of 26 with 0 analyzer errors, 0 `EMIT_ERROR` and 0 emit markers; the 9 packages that
compiled before are byte-identical to the baseline; `dart:js_interop` output is unchanged (0 of 2,431 files differ);
parity 83/83, with only the new `pjs*` fixture files in `test/api/parity-allowlist.json`. B compiles 23 of 26 (39
analyzer errors) and adds 1,996 `MEMBER_RESTATED` warnings, a diagnostic for a change that loses nothing (refused under
D-49 point 8). B's work is archived outside the repository and discarded. A's deviations from D-48 are accepted and
recorded as D-49 (the `Array` heritage condition, bounds, raw clauses checked in both views, per-scope prefixes, the two
heritage conflict diagnostics and the `JS$name` rename, the `EventTarget` member table, monaco under `--js-root
monaco`, diagnostics only for lossy changes). Finding F1 (should-fix, D-09): a member whose type PJS changes from the
TypeScript declaration carried no note in the output; sent as fix round 1.

**2026-12-20, fix round 1 (A).** F1 fixed: such a member now has a `/// TypeScript: …` doc comment naming the declared
type and the overridden member that decided it (129 on the 26 packages: pixi.js, hls.js, phaser). Rule 11 holds: a
correction the pre-PJS override chain already made (D-24) is replayed and stays silent, so output that compiled before
is unchanged; four tests pin the comment and its absence. Accepted. Planner checks: the comment text in the real-package
output; data scan clean; the `src/` diff is confined to the `package:js` backend, the IR's new `aliasFile` field (set
where a typedef is minted, skipped by structural identity and the walker). Planner fix at the merge: the `emitter/packagejs/` row of `docs/architecture.md` had gained an empty
table cell. Left for later: I-04 (initialized members, its own brief) and RS-29 (supertypes left out, accepted under
D-48).

## History

fix1 (2026-12-20): F1, doc comments on changed member types (D-49 point 8), sent in the implementer's thread.
