# Pass 3: Implementation Defects, 26-Row Verification & Regression Audit

## 1. Verification of the 26 Register Rows (`RC2-001`–`RC2-024`, `VFY-003`, `VFY-004`)

Every audit-04 reproducer in `audit/04-release-7f6e6e8/repro/` (14 CLI fixtures + `run-api-repros.ts`) was re-executed at `01ceeb2` in both `js_interop` and `package:js` targets and compiled with `dart analyze`, `dart compile js`, and (for `js_interop`) `dart compile wasm` on Dart SDK 3.13.5. All 14 original CLI reproducers analyzed with **0 errors/warnings** on generated files and compiled cleanly under `dart2js` and `dart2wasm`.

Adversarial variations were then constructed for every row (deeper inheritance chains, alternate member kinds, barrels, alias-only exports, cross-file bounds, watch edits, symlinked workspace roots, and Windows path strings), revealing **9 code defects** (`CL5-001` through `CL5-009`, including **2 regressions** vs `7f6e6e8` and **7 incomplete fixes**) plus **1 residual doc-drift group** (`CL5-010`).

### Row-by-Row Verification Summary

| ID | Brief | Original repro | Adversarial variation result | Row status | New finding |
|---|---|---|---|---|---|
| `RC2-001` | HG-9 | Pass (`@JS("MyLib")` both targets; `dart analyze`, `dart2js`, `dart2wasm` clean) | Pass on `export { MyLib as default }`, barrel `export { default } from "./a"`, dual namespace+default, class+namespace+default | **Fixed** | — |
| `RC2-002` | HG-9 | Pass (`export 'a.dart' show on_click, on_hover;`, compiles clean) | Fail on (a) `export * from "./b"; export { on as listen } from "./a";` where `b` exports `listen_click` (silently hides `b.dart`'s `listen_click` — **regression vs `7f6e6e8`**), (b) same-file `export { foo as on_click }` dropped, (c) `export { fn, fn_1 } from "./a"` where `fn`'s overload was collision-renamed `fn_1_2` (drops `const fn_1`, binds `fn_1` to `@JS("fn")`, breaks consumer compile) | **Incomplete** | `CL5-001`, `CL5-002` |
| `RC2-003` | HG-9 | Pass (`on_1, on_2`; `three` `ModelNode.dart` gains `Object3DNode`) | Fail on pure namespace `export default NS;` (`index.dart` emitted empty with 0 exports, 0 diagnostics) | **Incomplete** | `CL5-007` |
| `RC2-004` | HG-9 | Pass (`_helper`, `fn`, 1-star, 2-star, 2-hop barrel, 3-overload hiding) | Fail on `js_interop` alias-only `export { implA as _pub }` vs direct `export declare function _pub` across `export *` (`index.dart` leaves `b.dart`'s `$pub_1`/`$pub_2` exposed) | **Incomplete** | `CL5-008` |
| `RC2-005` | HG-9 | Pass (`Foo_1`, `Foo_baz` in `Foo_bar`, compiles clean) | Pass on static overload collision, alias-only `export { X as Foo_bar }`, `type Opt_on = { ... }`, inherited `Foo_bar extends Base` | **Fixed** | — |
| `RC2-006` | HG-9 | Pass (`on_click`, `foo_1` restated on `C`, compiles clean) | Fail on `A { toString(): string }` + `B { JS$toString: string }` -> `C extends A, B {}`: `memberName()` mangles restated `toString()` to `JS$toString_()`, failing `dart analyze`, `dart2js`, and `dart2wasm` | **Incomplete** | `CL5-003` |
| `RC2-007` | HG-9 | Pass (`StaticClash`, `OwnStaticAndInstance`, `PublicMod` all merged, 0 diagnostics) | Fail on (a) `ReadonlyArray<number>` vs `number[]` silently merged despite `tsc --strict` `TS2717` (**regression vs `7f6e6e8`**); (b) valid `tsc --strict` merges `x?: MaybeNum` (`MaybeNum = number \| undefined`) and `x?: "null" \| undefined` vs `x?: "null"` falsely split into `_2` | **Incomplete** | `CL5-004` |
| `RC2-008` | HG-11 | Pass (`WatchSession` matches cold build on removed/restored/retargeted `node_modules/pkg` and scoped `@sc/pkg`) | Fail in live `dart_bindgen -w` under symlinked root (`/tmp/...`): `readsThrough` and `cliWatch.ts` don't canonicalize paths, silently dropping removal of non-`node_modules` symlinked dirs (`./vendor/pkg`) and subdirs | **Incomplete** | `CL5-005` |
| `RC2-009` | HG-11 | Pass (`WatchSession` emits fresh `String get x` matching cold build) | Pass on all 6 variations: script global -> module, `declare global` -> module, same-file param default & enum, 2-hop barrel, intersection import change, `declare module` augmentation | **Fixed** | — |
| `RC2-010` | HG-10 | Pass (3-level, differing bounds, missing bound compile under `dart analyze` + `dart2js`) | Pass on cross-file same/different `Animal` bounds, bounded generic return `Kennel<U>`, F-bounded `Box<T>`, 0-param 3-level override, `I1`/`I2` generic clash | **Fixed** | — |
| `RC2-011` | HG-10 | Pass (`Box<Base \| null>`, `Pair<string>` widen and compile) | Pass on raw `Need<Box>`, `Need<SubNull>`, `MaybeBase` alias, generic `Maybe<Base>`, `Triple<string>` chained default, `Child<T extends Base \| null>` | **Fixed** | — |
| `RC2-012` | HG-10 | Pass (3-level chain, `JS$bar_2`, un-renamed `foo_1`/`foo_2` compile) | Fail on (a) `Sub extends Mid implements I` (compatible `I.foo()` after `Mid.foo: number` renamed to `JS$foo`) wrongly drops `implements I` (`HERITAGE_KIND_CONFLICT`); (b) getter+setter rename emits duplicate `MEMBER_KIND_CONFLICT` diagnostics/comments | **Incomplete** | `CL5-006` |
| `RC2-013` | HG-11 | Pass (`writeFiles`, `linkPackage`, cross-drive `D/lib/dep.dart`) | Pass on all traversal vectors (`../`, `/abs`, `C:/abs`, `.`, `""`, `@scope/..`, `@./pkg`, `@/pkg`), atomic pre-check, same-drive case normalization | **Fixed** | — |
| `RC2-014` | HG-10 | Pass (`activeProgram` deleted; `WeakMap<ProgramIndex, ProgramFacts>`) | Pass on concurrent `Promise.all([generate(), generate()])` + static no-module-state guard | **Fixed** | — |
| `RC2-015` | HG-10 | Pass (`HERITAGE_CYCLE` emitted; compiles clean) | Pass on self-cycle `Self extends Self`, alias cycle, 3-node cycle `C1->C2->C3->C1`, mixed class+interface cycle | **Fixed** | — |
| `RC2-016` | HG-10 | Pass (`BOUND_WIDENED` emitted on `index.dart`) | Pass on renamed variable, function, and class over a 2-hop barrel (`a -> mid -> index`) | **Fixed** | — |
| `RC2-017` | HG-11 | Pass (`JSBigInt`, `bool?`, `JSAny?` / `Null`; 0 `Unrepresentable*`) | Pass on negative bigint, widened `let`, optional params/props under both `strict: true` and `strict: false`, both targets | **Fixed** | — |
| `RC2-018` | HG-9 | Pass (`on_click`, `on_hover` from pos 1) | Pass on 2 repeated positions (`"x"`, `"y"` -> pos 2), nullable literals (`"click" \| null`), mixed literal/non-literal overloads | **Fixed** | — |
| `RC2-019` | HG-11 | Pass on parts 1 (`//server/share/a`), 2 (`C:/proj/missing.d.ts`), 3 (`directoryExists("/") === true`) | Fail on part 4 (`nativePathsInLine`): corrupts `/// <reference types="./a" />` to `\>`, misses quoted `"C:/Program Files/a.d.ts"`, splits non-file paths with spaces (`C:\Program Files/my out`) | **Incomplete** | `CL5-009` |
| `RC2-020` | HG-11 | Pass (all 3 `README.md` contradictions corrected) | Verified "Upgrading to 2.0.0" against `01ceeb2`; README examples typecheck in `package.test.ts` | **Fixed** | — |
| `RC2-021` | HG-11 | Pass (`pnpm --prod audit` and `pnpm audit`: 0 advisories) | Verified lockfile ranges and dev-only `parse5` override | **Fixed** | — |
| `RC2-022` | HG-11 | Pass (`ts.preProcessFile` catches all 6 import forms) | Verified unit tests in `test/api/package.test.ts` fail if side-effect/dynamic imports appear | **Fixed** | — |
| `RC2-023` | HG-11 | Partial (major docs updated) | Residual drift in `docs/v2-real-packages.md:183`, `docs/hardening/findings.md:137`, `docs/architecture.md:44`, `docs/decisions.md:53`, `ROADMAP.md:50`, `CLAUDE.md:21`, `docs/hardening/README.md:94` | **Incomplete** | `CL5-010` |
| `RC2-024` | HG-11 | Pass (`reportGenerationFailures`, `runSemanticPass` absent) | Reachability scan across all 27 modified `src/` files: 0 dead functions | **Fixed** | — |
| `VFY-003` | HG-9 | Pass (`JS$_fn_1`, `JS$_fn_2` in `package:js`) | Pass on top-level, namespace, collision (`JS$_coll_1_2`), barrels, and real `chart.js` (0 `UNUSED_ELEMENT` under `dart analyze`) | **Fixed** | — |
| `VFY-004` | HG-11 | Code inspection + macOS runtime (Linux Node 22 runtime unverified on this macOS host) | Per-link-directory watcher logic handles `node_modules` links on Linux; shares `CL5-005` symlinked-root `readsThrough` / `linked` mismatch and omits relative-import symlinks from `linkPaths()` | **Incomplete** | `CL5-005` |

## 2. Real-Package Regression Check (`01ceeb2` vs `7f6e6e8`)

A clean 2-process diff (`01ceeb2` in worktree vs `7f6e6e8` in `/tmp/audit05-old`, each from its own `cwd`) was run across 7 representative real npm packages (`@types/three`, `chart.js`, `hls.js`, `konva`, `@types/matter-js`, `phaser`, `pixi.js`) in both targets (2,566 generated libraries):

- **0 names removed from any `show` list** across all 7 packages in either target.
- **`hls.js`, `konva`, `matter-js`, `phaser` (both targets) and `pixi.js` (`js_interop`):** byte-identical to `7f6e6e8`.
- **Intentional improvements verified:**
  - `@types/three`: `ModelNode.dart` gained `Object3DNode` in both targets (`RC2-003`); `Three.dart` gained `WebGLStateExtension` and `Nodes.dart` gained `PassNodeExtension` in `package:js` (`D-62`).
  - `chart.js`: `scales/index.dart` gained 5 static `*_id` bindings (`js_interop`) and 10 extension/static names (`package:js`); `controllers/index.dart`, `core/index.dart`, `elements/index.dart`, `types.dart` gained extensions (`D-62`); `helpers.collection.dart` & `helpers.options.dart` renamed `_lookup_*`/`_readValueToProps_*` to `JS$_*` (`VFY-003`), reducing `dart analyze` output on `chart.js` (`package:js`) to **0 errors, 0 warnings** (15 `DEPRECATED_MEMBER_USE` infos only).
  - `pixi.js` (`package:js`): `colord/index.dart` gained `ColordExtension` (`D-62`); `scene/text/utils/updateTextBounds.dart` widened `any` against `AbstractText`'s 4th parameter bound (`HG-10`, `RC2-011`).

## 3. Test & Allow-List Strength Audit (Priority 4)

- **`test/api/parity-allowlist.json` & `test/api/parity.test.ts`:** **Verified correct.** `parity.test.ts:111` asserts `expect(differingPaths(...)).toEqual(allowed)` (exact set equality), so no allow-list entry can silently stay stale or pass without differing from `1.1.1`. All new entries correspond to new `hg9`/`hg10` sets or documented `three` `Nodes.dart`/`ModelNode.dart` improvements.
- **`test/api/package.test.ts` (`RC2-022`):** **Verified correct.** Uses `ts.preProcessFile` and explicitly tests all 6 import syntaxes; passes all 18 tests.
- **Test blind spots found:**
  1. `test/api/paths.test.ts:146` tested `'see /// <reference path="./a"> and a / b'` without the closing `/>` of a real triple-slash directive, missing `CL5-009`.
  2. `test/cli.test.ts:475` only tested a symlink under `node_modules/` (matched by the hardcoded `/node_modules/` regex in `cliWatch.ts:75`), missing `CL5-005`.
  3. `test/decl/names-exports-merge.test.ts` tested `ReadonlyArray<string>` vs `readonly string[]`, never `ReadonlyArray<string>` vs `string[]` (missing `CL5-004` regression); tested `export { on as listen, other as listen_click }`, never `export * from "./b"; export { on as listen } from "./a"` (missing `CL5-001` regression); tested `RC2-006` without `toString()` vs `JS$toString` (missing `CL5-003`).
- Targeted suite run at `01ceeb2`: `pnpm exec tsc --noEmit` (0 errors), `pnpm test:browser` (1/1 passed in headless Chrome), and all 8 HG-9/10/11 unit test files (237/237 tests passed).

## 4. Deferred / Accepted Rows & Open Issues Check

- `REL-010`, `REL-011`, `REL-013` (Deferred): none worsened by HG-9/10/11; none triggered on the 26 real packages. (`CL5-008` is adjacent to `REL-013` via `aliasOnlyNames` + `HD-30` naming discrepancy, not a re-raising of `REL-013`.)
- `CA-20`: deferral trigger fired at audit 04 and was cleared by `HG-11` (`RC2-021`).
- `I-21`–`I-24`, `RS-01`–`RS-35`: reviewed and not re-raised; none worsened by this round.

## Coverage Table (Pass 3)

| Area | Files / lines | Method | Status |
|---|---|---|---|
| All 27 modified `src/` files (`7f6e6e8..01ceeb2`) | 15,687 lines total | Full read of 22 files; full diff + targeted full-section read of `packagejs/declarations.ts`, `packagejs/types.ts`, `jsinterop/declarations.ts`, `symbolGeneration.ts`, `semantic/names.ts`, `resolution/run.ts`, `cli.ts` | Done |
| 7 unmodified `src/` touchpoints (Section B) | 1,945 lines | Full read (`generate.ts`, `inputs.ts`, `typeQuery.ts`, `keywords.ts`, `jsinterop/names.ts`); targeted read (`exports.ts`, `library.ts`) | Done |
| Modified `test/` & synthetic fixtures (Section C) | 6,365 test lines + `hg9`/`hg10` fixtures | Full read of `names-exports-merge`, `hg10`, `inferred-types`, `inferred-and-paths`, `package`, `hg9`/`hg10` probes & READMEs; full diffs of `cli`, `watch-differential`, `watch`, `node`, `memory`, `paths`, `generate`, `parity-allowlist`, `baseline` | Done |
| Runtime verification | 14 audit-04 repros + 26 adversarial cases + 7 real packages diff + live `-w` + headless Chrome + `dart analyze`/`dart2js`/`dart2wasm` | Executed directly on `01ceeb2` & `7f6e6e8` | Done |
