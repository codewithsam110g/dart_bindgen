# Master Closing Audit Report — `dart_bindgen` `2.0.0` Candidate (`01ceeb2`)

- **Audited commit:** `01ceeb25374220482fc3bcb4c612341e5802ae30` (`01ceeb2`, `dev`)
- **Comparison baselines:** `7f6e6e8` (pre-fix commit, archived to `/tmp/audit05-old`) and published `dart_bindgen@1.1.1`
- **Method:** Independent outside closing audit following `<skills>/audit/SKILL.md` (5 passes in order). **No subagents** were used; every file, diff, reproducer, variation, and runtime check was inspected and executed directly in this session. **Session memory status:** no project auto-memory loaded; global working rules and repository `AGENTS.md` active. Static, runtime, and cross-platform evidence are kept separate below.

---

## 1. Closing Audit Verification Table (All 26 Rows)

Summary: **16 Fixed · 10 Incomplete · 0 Not fixed** (all 26 original reproductions pass at `01ceeb2`; 10 rows have confirmed gaps or regressions exposed by adversarial variations or residual doc checks).

| Row | Brief | Verdict | Independent Evidence at `01ceeb2` | Follow-up |
|---|---|---|---|---|
| `RC2-001` | HG-9 | **Fixed** | Original repro + 4 variations (`export { X as default }`, barrel `export { default }`, dual namespace+default, class+namespace+default) all emit `@JS("MyLib")` / `@JS("MyLib.extra")` in both targets; `dart analyze`, `dart2js`, `dart2wasm` clean; runtime probe in `def_files/synthetic/hg9/root/`. | — |
| `RC2-002` | HG-9 | **Incomplete** | Original repro (`export { on }`, `export { NS }`, `export default on`, `export { on as listen }`) fixed and compiles clean. **Gaps:** (1) **regression vs `7f6e6e8`**: `export * from "./b"; export { on as listen } from "./a"` silently hides `b.dart`'s `listen_click` with 0 diagnostics, and same-file `export { foo as on_click }` is dropped; (2) collision-renamed overload (`fn_1_2` beside `const fn_1`) causes `export { fn, fn_1 }` to drop `const fn_1` and bind `fn_1` to `@JS("fn")`. | `CL5-001`, `CL5-002` |
| `RC2-003` | HG-9 | **Incomplete** | Original repro (overloaded functions, dual-facet type+value; Three.js `ModelNode.dart` gains `Object3DNode`) fixed in both targets. **Gap:** pure namespace `import { NS } from "./a"; export default NS;` still writes an empty `index.dart` with 0 exports and 0 diagnostics. | `CL5-007` |
| `RC2-004` | HG-9 | **Incomplete** | Original repro (`_helper`, `fn`, 1-star, 2-star, 2-hop barrel, 3-overload star hiding) fixed in both targets. **Gap:** in `js_interop`, alias-only `export { implA as _pub }` emits `JS$_pub_1` while direct `_pub` emits `$pub_1`, so `export * from "./a"; export * from "./b"; export { _pub } from "./a";` leaves `b.dart`'s `$pub_1`/`$pub_2` exposed. | `CL5-008` |
| `RC2-005` | HG-9 | **Fixed** | Original repro (`Foo_bar`) + static overload collision + alias-only class name (`export { X as Foo_bar }`) + `type Opt_on = { ... }` + inherited `Foo_bar extends Base` all pass `dart analyze`, `dart2js`, and `dart2wasm`. | — |
| `RC2-006` | HG-9 | **Incomplete** | Original repro (`on_click`, `foo_1`) + property-vs-method (`on_click`) + generic cross-key setter (`readonly toString: T` vs `JS$toString: U`) + `D extends C` pass. **Gap:** cross-key `A { toString(): string }` vs `B { JS$toString: string }` is mangled by `memberName()` to `JS$toString_()`, failing `dart analyze` (`conflicting_inherited_method_and_setter`, `extension_type_inherited_member_conflict`) and `dart2js`. | `CL5-003` |
| `RC2-007` | HG-9 | **Incomplete** | Original repro (`StaticClash`, `OwnStaticAndInstance`, `PublicMod`) + union order + fn param names + `Array<T>`/`T[]` + accessor folding pass. **Gaps:** (1) **regression vs `7f6e6e8`**: `identity.ts:64-70` conflates `ReadonlyArray<T>` with `Array<T>`, silently merging invalid TS (`TS2717`); (2) `merge.ts:680` falsely splits valid `tsc --strict` merges `x?: MaybeNum` (`MaybeNum = number \| undefined`) and `x?: "null" \| undefined` vs `x?: "null"`. | `CL5-004` |
| `RC2-008` | HG-11 | **Incomplete** | Original `WatchSession` repro + scoped `@sc/pkg` remove/restore/retarget + symlink replaced by real dir all match cold builds byte-for-byte. **Gap:** `WatchSession.readsThrough` (`src/watch.ts:575`) and `cliWatch.ts:102-107` don't canonicalize paths under a symlinked workspace root (`/tmp/...`), so live `dart_bindgen -w` misses removal of non-`node_modules` symlinked dirs (`./vendor/pkg`) and subdirs. | `CL5-005` |
| `RC2-009` | HG-11 | **Fixed** | Original repro + 6 variations (script global -> module, `declare global` -> module, same-file param default & enum, 2-hop barrel, intersection import change, `declare module` augmentation) all match cold builds byte-for-byte (`D-64`). | — |
| `RC2-010` | HG-10 | **Fixed** | Original 3-level/differing/missing-bound repro + cross-file same/different `Animal` bounds + bounded return `Kennel<U>` + F-bounded `Box<T>` + 0-param 3-level override + `I1`/`I2` generic clash all pass `dart analyze` and `dart2js` (`D-63`). | — |
| `RC2-011` | HG-10 | **Fixed** | Original repro (`Box<Base \| null>`, `Pair<string>`) + raw `Need<Box>` + `Need<SubNull>` + `MaybeBase` alias + `Maybe<Base>` + `Triple<string>` chained default + `Child<T extends Base \| null>` all pass `dart analyze` and `dart2js` with accurate `BOUND_WIDENED` diagnostics. | — |
| `RC2-012` | HG-10 | **Incomplete** | Original repro (3-level chain, `JS$bar_2`, un-renamed `foo_1`/`foo_2`, `foo_1` collision -> `JS$foo_1`, `dynamic` + `JS$dynamic`, 2-level `EventTarget`) passes `dart analyze` and `dart2js`. **Gaps:** `absorb()` feeds `Mid`'s renamed member kind into `kinds`, wrongly dropping compatible `implements I` on `Sub extends Mid implements I` (`HERITAGE_KIND_CONFLICT`); getter+setter renames emit duplicate `MEMBER_KIND_CONFLICT` diagnostics/comments. | `CL5-006` |
| `RC2-013` | HG-11 | **Fixed** | All traversal vectors rejected atomically with `DartBindgenError("INVALID_INPUT")` before writing (`writeFiles` & `linkPackage`); cross-drive `D:/lib/dep.d.ts` → `D/lib/dep.dart` and same-drive case mismatch `c:/lib/dep.d.ts` → `lib/dep.dart` verified and analyzed. | — |
| `RC2-014` | HG-10 | **Fixed** | `activeProgram` and module-level maps removed in favor of `WeakMap<ProgramIndex, ProgramFacts>`; concurrent `Promise.all([generate(), generate()])` verified isolated; static guard in `test/decl/hg10.test.ts` passes. | — |
| `RC2-015` | HG-10 | **Fixed** | Original 2-node class cycle + self-cycle + alias cycle + 3-node cycle + mixed class+interface cycle all emit `HERITAGE_CYCLE` and pass `dart analyze` and `dart2js` in both targets. | — |
| `RC2-016` | HG-10 | **Fixed** | Original repro + renamed variable, function, and class across a 2-hop barrel all report `BOUND_WIDENED` on `index.dart` under their public names. | — |
| `RC2-017` | HG-11 | **Fixed** | Original repro + negative bigint, widened `let`, optional properties & default parameters under both `strict: true` and `strict: false`, both targets, match explicit annotations with 0 `Unrepresentable*` degradations. | — |
| `RC2-018` | HG-9 | **Fixed** | Original repro + 2 repeated literal positions (`"x"`, `"y"` → pos 2) + nullable literals (`"click" \| null`) + mixed literal/non-literal overloads all select the first distinguishing position. | — |
| `RC2-019` | HG-11 | **Incomplete** | Parts 1 (`join("//server/share", "a") === "//server/share/a"`), 2 (`canonicalOf("c:/proj/missing.d.ts") === "C:/proj/missing.d.ts"`), and 3 (`directoryExists("/") === true`) fixed. **Gap:** part 4 (`nativePathsInLine`) corrupts `/// <reference types="./a" />` to `\>`, misses quoted paths, and splits extensionless paths with spaces. | `CL5-009` |
| `RC2-020` | HG-11 | **Fixed** | All 3 `README.md` contradictions corrected (`26 of 26`, `I-04` removed from limitations, `JS$_helper`/`$helper_1`/`JS$_helper_1` per `HD-30`); "Upgrading to 2.0.0" matches `01ceeb2`; library examples typecheck against packed `.d.ts`. | — |
| `RC2-021` | HG-11 | **Fixed** | `pnpm --prod audit --json` (43 prod deps) and `pnpm audit --json` (264 total deps) both report **0 advisories** across all severities; `CA-20` cleared. | — |
| `RC2-022` | HG-11 | **Fixed** | `test/api/package.test.ts` replaced broken regex with `ts.preProcessFile(text, true, true).importedFiles` and proves all 6 import forms (incl. side-effect and dynamic `import()`) are caught. | — |
| `RC2-023` | HG-11 | **Incomplete** | Major docs (`AGENTS.md`, `CONTRIBUTING.md`, `ROADMAP.md` v2.0.0, `docs/procedures/release.md`, `docs/README.md`, `docs/roadmap.md`, `1.3.0`→`2.1.0`) updated. **Gap:** residual drift in `docs/v2-real-packages.md:183` (stale `4 UNUSED_ELEMENT`), `docs/hardening/findings.md:137` (`Fixed: 77` vs `103`), `docs/architecture.md:44`, `docs/decisions.md:53`, `ROADMAP.md:50`, `CLAUDE.md:21`, `docs/hardening/README.md:94`. | `CL5-010` |
| `RC2-024` | HG-11 | **Fixed** | `reportGenerationFailures` and `runSemanticPass` completely removed (0 occurrences in `src/`, `tools/`, `test/`); 0 dead exported functions in all 27 modified `src/` files. | — |
| `VFY-003` | HG-9 | **Fixed** | `package:js` overloaded leading-`_` exports emit `JS$_fn_1`/`JS$_fn_2` across top-level, namespaces, collision (`JS$_coll_1_2`), barrels, and real `chart.js` (0 `UNUSED_ELEMENT` under `dart analyze`). | — |
| `VFY-004` | HG-11 | **Incomplete** | `src/cliWatch.ts:99-128` adds Linux per-link-directory watchers for `node_modules` links with inode+birthtime tracking (**Linux Node 22 runtime unverified** on this macOS host). **Gap:** shares `CL5-005` (`readsThrough`/`linked` uncanonicalized mismatch under symlinked roots, and `linkPaths()` omits relative-import symlinked directories). | `CL5-005` |

---

## 2. Prioritized New Findings (`CL5`)

### P0 / P1 (Critical / High)

**None (0 critical, 0 high).** No finding breaks any of the 26 real packages, the Dart gate corpora, `dart_bindgen` packaging, or ordinary usage of the primary `RC2-001`–`RC2-024` / `VFY-003`–`VFY-004` scenarios.

### Medium (5 findings — 2 regressions, 3 incomplete fixes)

| ID | Root Cause / Title | Type | Where | Impact |
|---|---|---|---|---|
| **`CL5-001`** | `js_interop` renamed literal-keyed overloads (`export { on as listen }`) silently hide an `export *` member (`listen_click`), and same-file aliases colliding with `<fn>_<lit>` are dropped | **Regression** (`HG-9`) + pre-existing (`OVL`) | `publicNames.ts:116-135,207-208`; `overloads.ts:336-352` | Silently hides a real TS export with 0 diagnostics; affects `2.0.0` frozen names |
| **`CL5-002`** | Barrel re-export of a collision-renamed overload (`fn_1_2` beside `const fn_1`) drops `const fn_1` and binds `fn_1` to `@JS("fn")` | **Incomplete fix** (`RC2-002`) | `publicNames.ts:202-227` | Silently drops `const fn_1`, binds wrong JS symbol, fails consumer `dart analyze` (`invalid_assignment`) |
| **`CL5-003`** | `js_interop` cross-key `Object`-member restatement (`A.toString()` vs `B.JS$toString`) mangles restatement to `JS$toString_()` | **Incomplete fix** (`RC2-006`) | `jsinterop/declarations.ts:366-373` | Fails `dart analyze` and `dart2js` (`extension_type_inherited_member_conflict`, `conflicting_inherited_method_and_setter`) |
| **`CL5-004`** | `mergeClassInterface` / `typeIdentity` silently merges invalid `ReadonlyArray<T>` vs `T[]`, and falsely splits valid optional-alias (`MaybeNum`) and `"null"`-literal merges | **Regression** (`HG-9`) + **Incomplete fix** (`RC2-007`) | `semantic/identity.ts:64-70`; `semantic/merge.ts:678-683` | Splits valid TS merges into `Name`/`Name_2` (dropping members on subclasses); silently merges invalid `TS2717` |
| **`CL5-005`** | `WatchSession.readsThrough` and `cliWatch` fail to canonicalize paths under a symlinked workspace root (`/tmp/...`), missing non-`node_modules` symlink & subdir removals | **Incomplete fix** (`RC2-008`, `VFY-004`) | `src/watch.ts:575-579`; `src/cliWatch.ts:70-79,102-107` | Live `dart_bindgen -w` misses removal under symlinked roots, violating `D-16` |

### Low (5 findings — all incomplete fixes)

| ID | Root Cause / Title | Type | Where | Impact |
|---|---|---|---|---|
| **`CL5-006`** | `package:js` 3-level `MEMBER_KIND_CONFLICT` wrongly drops compatible `implements I` (`HERITAGE_KIND_CONFLICT`) and duplicates getter/setter rename diagnostics | **Incomplete fix** (`RC2-012`) | `packagejs/declarations.ts:2020-2029,2175-2185` | Compiles clean; loses one compatible `implements` edge and duplicates a diagnostic |
| **`CL5-007`** | `export default NS` of a pure namespace emits an empty `index.dart` | **Incomplete fix** (`RC2-003`) | `packagejs/publicNames.ts:154-169` | Empty barrel file with 0 exports and 0 diagnostics |
| **`CL5-008`** | `js_interop` alias-only leading-`_` overload (`export { impl as _pub }`) emits `JS$_pub_1` instead of `$pub_1`, breaking explicit `export *` hiding | **Incomplete fix** (`RC2-004`) | `jsinterop/index.ts:80-89`; `packagejs/index.ts:250-264` | Inconsistent name in rare alias-only `_` overload + conflicting star export |
| **`CL5-009`** | Windows CLI `nativePathsInLine` corrupts `/>` → `\>`, misses quoted paths, and splits extensionless paths with spaces | **Incomplete fix** (`RC2-019`) | `src/reporting/path.ts:29-38`; `test/api/paths.test.ts:146` | Minor Windows `-l` display formatting defects |
| **`CL5-010`** | Residual doc inaccuracies (`v2-real-packages.md:183`, `findings.md:137`, `architecture.md:44`, `decisions.md:53`, `ROADMAP.md:50`, `CLAUDE.md:21`, `hardening/README.md:94`) | **Incomplete fix** (`RC2-023`) | Secondary docs / registers | Internal record drift only; `README.md` is accurate |

---

## 3. Coverage Achieved vs Denominator

| Denominator Group (from `01_PLAN.md`) | Planned | Achieved | Notes |
|---|---|---|---|
| A. Modified `src/` files (`7f6e6e8..01ceeb2`) | 27 files (15,687 lines) | **27 / 27 (100%)** | 22 files read in full + diff; 5 large files read by complete diff + full read of every touched/interacting subsystem |
| B. Unmodified `src/` touchpoints | 7 files (1,945 lines) | **7 / 7 (100%)** | Full read of 5 files; targeted section read of `exports.ts` and `library.ts` |
| C. Modified `test/` & synthetic fixtures | 19 test files (6,365 lines) + `hg9`/`hg10` | **19 / 19 + fixtures (100%)** | Full reads of new test files/probes/READMEs + full diffs of modified tests |
| D. Docs, packaging, dependencies, comparisons | All listed docs, tarball, audit, `7f6e6e8` diff | **Done** | Built/packed tarball + CLI/API/Chrome smoke tests; `pnpm audit`; `d3-check-decisions`; 2-process `01ceeb2` vs `7f6e6e8` diff on 7 real packages (2,566 libs); `chart.js` `dart analyze` |

### What Was Not Covered and Why
1. **Linux + Node 22 live watch execution (`VFY-004`):** this machine is macOS arm64 running Node v24.22.1; `src/cliWatch.ts`'s Linux-only branch (`if (process.platform === "darwin" || process.platform === "win32") return;`) was audited statically and via macOS live testing of shared helpers (`readsThrough`, `linkPaths`), not executed on Linux Node 22.
2. **Native Windows host execution (`RC2-013c`, `RC2-019` part 4):** Windows path handling (`nativePathsInLine`, `deriveOutputPath`, `canonicalOf`) was verified via unit/runtime invocation with `platform="win32"` and POSIX/drive paths on macOS, not on a Windows VM.
3. **Full `test:stress`, `test:parity`, and full 26-package `pnpm real-packages` Dart compilation:** skipped per the request's machine-load constraint (full gate passed on `01ceeb2`, and targeted checks covered `chart.js` `dart analyze`, 7 major real packages' JS diff vs `7f6e6e8`, `tsc --noEmit`, `pnpm test:browser`, and 237 HG-9/10/11 unit tests).

### Queue for Any Later Phase
- Verify `VFY-004` + `CL5-005` fix on Linux with Node 22 in CI.
- Verify `CL5-009` fix on Windows CI.

---

## 4. Recommendation

**Recommendation: Ship after named fixes.**

`01ceeb2` is dramatically stronger than `7f6e6e8`: all 16 fully-fixed rows (including `RC2-001` `--root-is-default`, `RC2-009` watch `I-04`, `RC2-010`/`RC2-011`/`RC2-014`–`RC2-017` `package:js` & inferred types, `RC2-013` path traversal, `RC2-020` `README.md`, `RC2-021` 0 audit advisories, `VFY-003`), the packed 14-file tarball, browser bundle, and 7-package real-world diff are solid with **0 critical and 0 high findings**.

However, five small, localized medium defects — including **two direct regressions from `HG-9`** (`CL5-001`, `CL5-004`) and three incomplete fixes (`CL5-002`, `CL5-003`, `CL5-005`) — affect public Dart names/merges that freeze at `2.0.0`, Dart compilation on `toString()`/`JS$toString` diamonds, or live `-w` behavior under symlinked workspace roots. Recommend fixing **`CL5-001`, `CL5-002`, `CL5-003`, `CL5-004`, `CL5-005`** (plus the low doc cleanups in **`CL5-010`** and setting the **`CHANGELOG.md` `2.0.0` release date**), re-running the gate (including Linux Node 22 CI), and then shipping `2.0.0`. Low findings `CL5-006`–`CL5-009` are optional to include in the same small patch or defer to `2.0.1`.
