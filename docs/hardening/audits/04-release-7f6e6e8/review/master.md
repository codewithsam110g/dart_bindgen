# Master Audit List — `dart_bindgen` 2.0.0 Candidate (`7f6e6e8`)

**Release Recommendation:** **Do not release `2.0.0` at `7f6e6e8` (`NO-GO`)** — resolve the 1 critical and 12 high findings (especially P0 `RC2-001` silent runtime crash under `--root-is-default`, P1 OVL/EXP barrel & `js_interop` analyzer/compiler failures `RC2-002`–`RC2-006`, `I-20` merge regressions `RC2-007`, D-16 watch divergences `RC2-008`–`RC2-009`, `package:js` PJS compiler failures `RC2-010`–`RC2-012`, and public API path traversal `RC2-013`), plus fix the user-facing `README.md` contradictions (`RC2-020`) and patch `minimatch` via `@ts-morph/common@0.29.1` (`RC2-021`).

---

## 1. P0 / P1 — Must Fix Before `2.0.0` Release (13 Findings: 1 Critical, 12 High)

Grouped by root cause (no duplicate rows; related root causes linked):

### P0 — Critical (1)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-001** | `--root-is-default` silently binds `<root>.<ClassName>` instead of `<root>` on dual default+named exports | `src/engine/emitter/packagejs/routes.ts:104` | **Runtime (Node + headless Chrome):** emits `@JS("MyLib.MyLib")`, compiles clean, throws `TypeError` at runtime in both targets |

### P1 — High (12)

#### Group A — Barrel & Export Graph (`EXP` × `OVL` Interaction)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-002** | Literal-keyed overloads (`OVL`) break barrel re-exports in `dart:js_interop` | `src/engine/emitter/packagejs/publicNames.ts:154` | **Runtime (`dart analyze` + `dart2js`):** `export 'a.dart' show on_1, on_2;` against `on_click`, `on_hover` -> `undefined_shown_name`, `undefined_function` |
| **RC2-003** | `export default X` / `export = X` barrels emit only the first facet, dropping overloads and dual-facet types (confirmed in in-repo `three` `ModelNode.dart`) | `src/engine/emitter/packagejs/publicNames.ts:127` | **Runtime (`dart analyze` + `dart2js` + `three`):** `show on_1;` drops `on_2`; `ModelNode.dart` emits `show JS$Object3DNode;` dropping `Object3DNode` type |
| **RC2-004** | `explicitExportOrigins` (`EXP-2a`) keys by TS name instead of Dart names, hiding/dropping explicit re-exports of overloads, leading-`_`, and keywords | `src/engine/emitter/packagejs/index.ts:168` | **Runtime (`dart analyze` + `dart2js`):** hides `JS$_helper`, `fn_1`, `fn_2` from both stars or drops `show` directive entirely in both targets |

#### Group B — `dart:js_interop` Overload Naming & D-50 Restatement (`OVL`, `I-08`)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-005** | `js_interop` literal-keyed overload naming collides with owner extension type's own name | `src/engine/emitter/jsinterop/overloads.ts:242` | **Runtime (`dart analyze` + `dart2js`):** `external void Foo_bar(String k);` inside `extension type Foo_bar` -> `constructor_with_return_type`, `duplicate_constructor` |
| **RC2-006** | `js_interop` inherited member conflict detection (`D-50`) groups by JS key first, missing cross-key Dart name collisions | `src/engine/emitter/jsinterop/declarations.ts:820` | **Runtime (`dart analyze` + `dart2js`):** `C extends A, B` misses both OVL (`on_click`) and non-OVL (`foo_1`) cross-key collisions -> `extension_type_inherited_member_conflict` |

#### Group C — Class+Interface Merging (`I-20`, `D-60`)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-007** | `mergeClassInterface` ignores `isStatic` and rejects `public` modifier, splitting valid TS merges into `Box` / `Box_2` | `src/engine/semantic/merge.ts:639` | **Runtime (`tsc --noEmit --strict` + CLI):** 3 `tsc`-valid merge shapes falsely emit `DECLARATION_MERGE_CONFLICT` and split types |

#### Group D — Watch Mode D-16 Equivalency (`I-11`, `I-04`)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-008** | Watch mode diverges from cold build when a symlinked dependency dir (`node_modules/pkg`) is removed while its target remains | `src/watch.ts:195` | **Runtime (`WatchSession` vs cold):** incremental keeps `store/pkg/index.dart` (`unresolved: 0`) vs cold `unresolved: 1` |
| **RC2-009** | Watch mode `StatementCache` replays stale `I-04` inferred types when a sibling value in the same file changes | `src/engine/phase/symbolGeneration.ts:154` | **Runtime (`WatchSession` vs cold):** incremental emits stale `external num get x;` vs cold `external String get x;` |

#### Group E — `package:js` Backend (`PJS`, `D-48`, `D-61`)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-010** | `package:js` `overrideBounds` fails `dart analyze` and `dart2js` on 3-level chains, differing bounds, and missing bounds | `src/engine/emitter/packagejs/declarations.ts:1049` | **Runtime (`dart analyze` + `dart2js`):** all 3 shapes fail with `invalid_override` |
| **RC2-011** | `package:js` `widenToBound` fails `dart analyze` and `dart2js` on nullable type args and non-conforming defaults | `src/engine/emitter/packagejs/types.ts:154` | **Runtime (`dart analyze` + `dart2js`):** `Box<Base?>` and `Pair<String, Other>` fail with `type_argument_not_matching_bounds` |
| **RC2-012** | `package:js` `MEMBER_KIND_CONFLICT` fails on 3-level chains, silently shadows existing `JS$name`, and over-renames overloads | `src/engine/emitter/packagejs/declarations.ts:520` | **Runtime (`dart analyze` + `dart2js`):** `Sub2 extends Sub extends Base` fails with `conflicting_field_and_method`; `JS$bar` silently shadowed |

#### Group F — Public API Security & Path Containment (`API-1`, `D-40`)
| ID | Title | Where | Evidence |
|---|---|---|---|
| **RC2-013** | Path traversal in `writeFiles` (`../`) and `linkPackage` (`@scope/..`), plus cross-drive Windows `GeneratedFile.path` escape (`D:/...`) | `src/api/node.ts:126`, `src/api/memory.ts:116` | **Runtime:** wrote `escaped.dart` outside `outDir`; wrote `/node_modules/evil.d.ts`; emitted `GeneratedFile.path = "D:/lib/dep.dart"` |

---

## 2. P2 / P3 — Medium and Low Findings (11 Findings: 8 Medium, 3 Low)

### Medium (8)
- **`RC2-014`** (Implementation): Module-level mutable `activeProgram` in `src/engine/emitter/packagejs/declarations.ts:103` violates D-20 and retains `ProgramIndex` in memory.
- **`RC2-015`** (Implementation): Direct class `extends` cycle in `package:js` bypasses `HERITAGE_CYCLE` and fails Dart compilation.
- **`RC2-016`** (Implementation): `package:js` `planPublicNames` (`src/engine/emitter/packagejs/index.ts:313`) silently drops `BOUND_WIDENED` diagnostics on renamed re-exports.
- **`RC2-017`** (Implementation): `I-04` (`src/engine/parser/type/inferred.ts:118`) degrades `bigint`, `null`, `undefined`, and strict optional-property unions (`boolean | undefined`) to `Unrepresentable*` typedefs.
- **`RC2-018`** (IVI): `OVL` `keyLiterals` (`src/engine/emitter/jsinterop/overloads.ts:75`) fails to skip a parameter position with a single repeated literal (violates D-57 "distinct").
- **`RC2-019`** (Implementation): Core path/identity/FS/Windows defects (`join("//server/share", "a")`, `identities.ts:76` lowercase drive root slice, empty `MemoryFileSystem.directoryExists("/")`, `nativePathsInLine` splitting paths with spaces).
- **`RC2-020`** (IVI): `README.md` has three direct factual contradictions of `2.0.0` (`package:js` "9 of them" at line 519, `I-04` limitation at lines 652–654, `_helper -> $helper` at line 496).
- **`RC2-021`** (Security): Production `minimatch@10.2.6` carries two moderate advisories (`CA-20` deferral trigger fired; `@ts-morph/common@0.29.1` fixes both); devDependencies carry critical (`vite`) and high (`ws`, `parse5`) advisories.

### Low (3)
- **`RC2-022`** (Implementation): `test/api/package.test.ts:75` ignores side-effect `import "..."` and dynamic `import("...")` when checking browser bundle purity.
- **`RC2-023`** (IVI): Stale project/release/milestone docs (`AGENTS.md`, `CONTRIBUTING.md`, `ROADMAP.md`, `CLAUDE.md`, `docs/architecture.md`, `docs/roadmap.md`, `docs/procedures/release.md`, `docs/v2-real-packages.md`, `1.3.0` vs `2.1.0`, corpus count drift `1,729`/`1,744`/`1,746` vs `1,773`, `/tmp/pjs-real` in internal briefs).
- **`RC2-024`** (Inventory): Dead exported functions `reportGenerationFailures` (`src/reporting/run.ts:37`) and `runSemanticPass` (`src/engine/semantic/run.ts:27`) — cleanup recommendation only.

---

## 3. Coverage Achieved vs Denominator (`01_PLAN.md`)

| Denominator Slice (`01_PLAN.md`) | Planned | Achieved | Notes |
|---|---|---|---|
| `src/` delta files (`v1.1.1..7f6e6e8`) & interacting files | All delta files line-by-line + full reachability over 111 files (25,867 lines) | **~95% of delta & core pipeline read line-by-line; 100% static reachability** | Every new/changed file in `src/api/`, `src/resolution/`, `src/paths.ts`, `src/errors.ts`, `src/cli*.ts`, `src/reporting/`, `src/watch.ts`, `src/symbol/exports.ts`, `src/engine/parser/type/inferred.ts`, `src/engine/semantic/`, `src/engine/emitter/{packagejs,jsinterop}/`, `src/engine/phase/` read line-by-line. Unchanged pre-v1.1.1 AST parser helpers (`src/engine/parser/*.ts` untouched in delta) were only spot-read where interacting. |
| `tools/` (9 files, 952 lines) | All read | **100% read** | Verified excluded from npm tarball. |
| Config & CI (9 files) | All read | **100% read + clean `tsup`/`npm pack` smoke test** | Verified exports, types, bin, `sideEffects: false`, CI permissions/pinning. |
| Intent docs (~35 files) | Full D3 decisions/logs, README, CHANGELOG, key briefs | **100% of core docs & logs + 6 key 2.0.0 milestone briefs + `d3-check-decisions`** | Pre-2.0.0 historical briefs (`S4-*`, `BND-1/3/4`) were not read line-by-line as out of scope. |
| Tests (63 delta test files) | Targeted review of key `api/`, `decl/`, `watch`, `jsinterop` tests + parity allowlist | **Read 18 core test files + parity allowlist + spot CLI diffs vs `1.1.1`** | Did not run expensive tiers (`test:stress`, `test:parity`, full `test:dart`) per request constraint; ran targeted `dart analyze` + `dart2js` + Node + headless Chrome + `tsc` probes on all hypotheses. |

---

## 4. What Was Not Covered (and Why)

1. **Direct re-execution on the 26 real npm packages in `<the pinned 26 packages>` — Blocked:**
   At audit time, `find <the pinned 26 packages> -type f | wc -l` returned **`0`** (empty directory shells dated Dec 25 00:00 — macOS automatic `/tmp` cleanup removed files older than 3 days). Because the audit is read-only and does not install packages or modify `/tmp/pjs-real`, real-package impact measurements (e.g. checking how many of the 26 packages hit `RC2-001`, `RC2-002`, `RC2-003`, or `RC2-007`) could not be executed live against `<the pinned 26 packages>`. We did verify `RC2-003` live on the in-repo `def_files/three/` corpus (`nodes/accessors/ModelNode.dart`).
2. **Live Windows execution (`I-12`–`I-15` / WFX) — Unverified live:**
   Audit ran on macOS (`darwin`); Windows-only code paths (`nativePathsInLine`, `tools/tier.mjs`, `tools/dart.ts`, `fromCorePath`/`toCorePath` on win32) were audited statically and via cross-platform unit probes (`createFileIdentities`, `paths.ts`), not executed on a Windows host.
3. **Full `dart compile wasm` (`dart2wasm`) probing on every synthetic reproducer — Partially unverified:**
   Synthetic reproducers were verified with `dart analyze` and `dart compile js` (`dart2js`), plus Node and headless Chrome for `RC2-001`. Wasm-specific codegen edges beyond `dart analyze` / `dart2js` were not re-probed (the full gate already passed `test:dart` including `dart2wasm` at `7f6e6e8`).
4. **Expensive test tiers (`test:stress`, full `test:parity`, full `test:dart`, `test:browser`) — Skipped per request:**
   Request explicitly instructed not to re-run expensive tiers unless a finding required them; targeted `1.1.1` vs `7f6e6e8` parity diffs were run on `three`, `leaflet`, and `i20` instead.
5. **Live npm publish, GitHub Release creation, and external repositories (`dart_bindgen-bindings`, site) — Out of scope.**

---

## 5. Later-Phase Queue

1. Re-run `pnpm real-packages` across all 26 freshly installed packages (both targets, especially `hls.js`, `konva`, `chart.js`, `pixi.js`, `three`, `matter-js`) after fixing `RC2-001`–`RC2-012` to verify zero regressions and inspect any `ModelNode.dart`-style diffs.
2. Run a live Windows verification pass on `RC2-013` (cross-drive) and `RC2-019` (`nativePathsInLine` with spaces, UNC `join`, lowercase drive `canonicalOf`).
3. Run the release checklist (`docs/procedures/release.md` updated per `RC2-023`) on the post-fix candidate: bump `package.json` to `2.0.0`, promote `CHANGELOG.md`, re-run `pnpm audit`, smoke-test the packed tarball (CLI + `dart_bindgen` + `dart_bindgen/node`).
