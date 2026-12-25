# Pass 3: Implementation Defects

**Audited commit:** `7f6e6e8`.
**Verification environment:** Node v24.22.1, pnpm 10.9.0, Dart SDK 3.13.5 (`dart analyze` + `dart compile js`), TypeScript 6.0.2 (`tsc --noEmit --strict`), headless Chrome (`--headless=new`, throwaway `--user-data-dir=/tmp/audit04-chrome2`).

---

## 1. Area-by-Area Findings Summary

### Area 1 — Resolution, Identities, Symlinks, and Paths (`I-09`, `I-10`, `I-11`)
- **Verified correct:** `I-09` symlink deduplication on normal symlinked inputs; `I-10` directive and module resolution reading TypeScript's resolved modules (`P7b` falsified against `1.1.1`: local ambient `declare module` was already reported unresolved in `1.1.1`, not a regression).
- **Defects found:**
  - `RC2-019` (Medium): `src/paths.ts:58` (`join("//server/share", "a")` returns `"//server/sharea"`), `src/resolution/identities.ts:76` (`canonicalOf` slices `parent.length + 1` when `parent` ends in `/`, turning `"c:/proj/missing.d.ts"` into `"C:/roj/missing.d.ts"`), and `src/reporting/path.ts:28-34` (`nativePathsInLine` splits on `" "`, corrupting Windows paths with spaces into mixed separators and mangling `"///"`).
  - `RC2-013` (High): Cross-drive Windows dependency (`C:/proj/main.d.ts` -> `D:/lib/dep.d.ts`) produces absolute `GeneratedFile.path = "D:/lib/dep.dart"`.

### Area 2 — Exports, Routes, Overloads, and `js_interop` (`EXP`, `OVL`, `I-08`)
- **Verified correct:** Basic `--root-is-default` on single default export (`export default Widget` without competing named export); basic OVL literal naming on non-barrel methods (`leaflet.dart` spot-diffed vs `1.1.1`).
- **Defects found:**
  - `RC2-001` (**Critical**, runtime-verified in Node + headless Chrome): `--root-is-default` on dual `export declare class MyLib ... export default MyLib;` binds `@JS("MyLib.MyLib")` instead of `@JS("MyLib")` because `planRoutes` (`src/engine/emitter/packagejs/routes.ts:104-125`) strips `"default"` without re-sorting candidates by path length, while `computeRoutes` sorted `"MyLib" < "default"` by code unit (true for **every** PascalCase name). Compiles clean, crashes at runtime (`TypeError: Cannot read properties of undefined`). Affects both targets.
  - `RC2-002` (**High**, runtime-verified via `dart analyze` + `dart2js`): OVL barrel re-exports (`export { on } from "./a"`, `export { NS } from "./a"`, `export default on`) emit `export 'a.dart' show on_1, on_2;` while `a.dart` declares `on_click`, `on_hover` → `undefined_shown_name` and `undefined_function`. (`export { on as listen } from "./a"` also emits `listen_1, listen_2` instead of literal names.)
  - `RC2-003` (**High**, runtime-verified via `dart analyze`, `dart2js`, and in-repo `def_files/three/src/nodes/accessors/ModelNode.d.ts`): `planPublicNames` (`src/engine/emitter/packagejs/publicNames.ts:127`) uses `symbol.facets.find((each) => each.emit)` for `export default X` / `export = X`, silently dropping all overload siblings (`on_2`, …) and the second facet of dual-facet symbols (in Three.js `ModelNode.dart`, re-exports `JS$Object3DNode` and drops the `Object3DNode` type). Affects both targets.
  - `RC2-004` (**High**, runtime-verified via `dart analyze` + `dart2js`): `explicitExportOrigins` (`src/engine/emitter/packagejs/index.ts:154-174`) stores raw TS `element.name` instead of emitted Dart names, so `resolveExports` never matches `_helper` (`JS$_helper`), overloads (`fn_1`/`fn_2` or `fn_a`/`fn_b`), keywords (`JS$in`), or dual facets (`JS$Foo`). Two stars + explicit hides the name from **both** libraries; one star + explicit hides it from the star and drops the explicit `show` directive entirely. Affects both targets.
  - `RC2-005` (**High**, runtime-verified via `dart analyze` + `dart2js`): `nameMemberOverloads` (`src/engine/emitter/jsinterop/overloads.ts:242-255`) omits `owner.dartName` from `taken`, emitting `external void Foo_bar(String k);` inside `extension type Foo_bar` → `constructor_with_return_type` and `duplicate_constructor`.
  - `RC2-006` (**High**, runtime-verified via `dart analyze` + `dart2js`): `visibleMembers` / `conflictingMembers` (`src/engine/emitter/jsinterop/declarations.ts:820-943`) still groups by JS key before Dart name, violating D-50 on cross-key Dart name collisions both with OVL (`A.on("click")` vs `B.on_click`) and without OVL (`A.foo` overloads `foo_1` vs `B.foo_1`) → `extension_type_inherited_member_conflict`.
  - `RC2-018` (**Medium**, runtime-verified): `keyLiterals` (`src/engine/emitter/jsinterop/overloads.ts:75-86`) checks `literals.filter(...).length >= 2` instead of distinct values (`new Set(...).size >= 2`), failing to advance past a repeated literal at position 0 to distinct literals at position 1.

### Area 3 — `package:js` Backend (`PJS`, `D-44`, `D-48`, `D-49`, `D-61`)
- **Verified correct:** `PJS` fixes on the synthetic `def_files/synthetic/pjs/` suite and `three` `constants.dart` / `ArcCurve.dart` parity spot-checks.
- **Defects found:**
  - `RC2-010` (**High**, runtime-verified via `dart analyze` + `dart2js`): `overrideBounds` (`src/engine/emitter/packagejs/declarations.ts:1049-1079`) fails `invalid_override` on (1) 3-level chains where `Mid` dropped its bound at emit time without mutating IR, (2) differing kept bounds (`Animal` vs `Dog`), and (3) missing bound overriding kept bound.
  - `RC2-011` (**High**, runtime-verified via `dart analyze` + `dart2js`): `widenToBound` / `provablyWithin` (`src/engine/emitter/packagejs/types.ts:103-105,154-169`) fails `type_argument_not_matching_bounds` on (1) nullable type arguments (`Box<Base | null>` -> `Box<Base?>`), and (2) omitted type arguments whose default does not conform (`Pair<U, T extends Base = Other>` -> `Pair<String, Other>`). (Falsified `= any`: emits `dynamic`, which Dart accepts.)
  - `RC2-012` (**High**, runtime-verified via `dart analyze` + `dart2js`): `decideHeritage` `MEMBER_KIND_CONFLICT` (`src/engine/emitter/packagejs/declarations.ts:520-590`) keeps the renamed member's original kind on `Sub`, so `Sub2 extends Sub extends Base` does not rename `foo` → `conflicting_field_and_method`. Also silently shadows when `Sub` already declares `JS$foo`, and emits superfluous `MEMBER_KIND_CONFLICT` renames on already-numbered overloads (`foo_1`, `foo_2` vs property `foo`).
  - `RC2-014` (**Medium**, static): Module-level `let activeProgram: object | undefined;` (`src/engine/emitter/packagejs/declarations.ts:103-112`) violates D-20 and retains the last `ProgramIndex` after a run finishes.
  - `RC2-015` (**Medium**, runtime-verified via `dart analyze` + `dart2js`): Direct class `extends` cycle (`class A extends B {} class B extends A {}`) bypasses `HERITAGE_CYCLE` → `recursive_interface_inheritance`.
  - `RC2-016` (**Medium**, runtime-verified): `planPublicNames` (`src/engine/emitter/packagejs/index.ts:313`) never drains `context.notes`, silently dropping `BOUND_WIDENED` diagnostics for renamed re-exports (`index.dart` writes `/* TypeScript: string */` with 0 diagnostics).

### Area 4 — Public Library API & CLI (`API-1..3`, `WFX`)
- **Verified correct:** Packed tarball exports (`dart_bindgen`, `dart_bindgen/node`, CLI bin), browser core boundary, `getStandardLibrary()`, `formatReport()`, `DartBindgenError` error contract.
- **Defects found:**
  - `RC2-013` (**High**, runtime-verified): `writeFiles` (`src/api/node.ts:126`) performs no containment check (`../escaped.dart` writes outside `directory`), and `linkPackage` (`src/api/memory.ts:116`) accepts `"@scope/.."` writing `/node_modules/evil.d.ts` outside any package directory.
  - `RC2-019` (**Medium**, runtime-verified): Empty `createMemoryFileSystem({}).directoryExists("/")` returns `false`.

### Area 5 — Watch Mode (`src/watch.ts`, `StatementCache`, `I-11`, `D-16`)
- **Verified correct:** Cross-file `I-04` edits (`P4a` in `probes3.ts`: `EQUAL? true`) and direct file-symlink deletion when the symlink was not cached via an unrecorded symlinked ancestor (`P4b`: `EQUAL? true`).
- **Defects found:**
  - `RC2-008` (**High**, runtime-verified): Deleting a pnpm-style symlinked dependency directory (`proj/node_modules/pkg -> store/pkg`) while `store/pkg/index.d.ts` stays on disk fails to trigger `invalidateResolutions()` in `src/watch.ts:195` (`project.getSourceFile(linkPath)` is `undefined` and `existsSync(linkPath)` is `false`, so `false !== false` is `false`). Incremental build keeps emitting `store/pkg/index.dart` and importing it (`unresolved: 0`), diverging from cold build (`unresolved: 1`, `typedef Dep = JSAny?;`).
  - `RC2-009` (**High**, runtime-verified): `valueTokensOf` (`src/engine/phase/symbolGeneration.ts:154-158`) only extracts `\btypeof\s+...` identifiers, ignoring initializer expressions (`readonly x = V;`). Editing `export const V = 1` to `export const V = "hello"` in the same file replays cached `Box` with stale `external num get x;` instead of cold `external String get x;`.

### Area 6 — Declaration Merging & Inferred Types (`I-20`, `I-04`)
- **Verified correct:** Basic class+interface merging (`i20` fixture spot-diffed vs `1.1.1`), accessor `get`/`set` inside merged class (`P4e` falsified: works cleanly), rejecting `readonly` mismatch (`P4d` falsified via `tsc --noEmit --strict`: `TS2687`).
- **Defects found:**
  - `RC2-007` (**High**, runtime-verified + falsified against `tsc --noEmit --strict`): `mergeNamedMembers` (`src/engine/semantic/merge.ts:639-657`) ignores `isStatic` (rejecting both class `static tag` + interface `tag`, AND class `static count; count;` + unrelated interface `extra`!) and rejects `public x` on class vs `x` on interface, emitting false `DECLARATION_MERGE_CONFLICT` and splitting valid TS merges into `Box` + `Box_2`.
  - `RC2-017` (**Medium**, runtime-verified): `lowerInferredType` (`src/engine/parser/type/inferred.ts:118-136`) degrades `bigint`, `null`, `undefined`, and `strictNullChecks` optional-property unions (`flag? = true` -> `boolean | undefined`) to `Unrepresentable*` typedefs instead of matching explicit annotations (`JSBigInt`, `JSAny?`, `bool?`). (Falsified `symbol`: both explicit and inferred degrade to `UnrepresentableSymbol`.)

### Area 7 — Tests & Instruments
- **Defects found:**
  - `RC2-022` (**Low**, static): `test/api/package.test.ts:75` destructures only capture group 1 (`const [, specifier]`) of a 3-alternative regex (`from "..." | import "..." | import("...")`), silently skipping side-effect and dynamic imports when checking that the core bundle imports no Node built-ins.

---

## 2. Falsified Hypotheses (Kept Out of Findings)

To avoid noise, every candidate was probed and the following were **falsified** (confirmed **Verified correct**):
- Static overload hoist collision with top-level `A_on_click` (`P2d`, `P2d2`): semantic naming assigns `on_1_2` / falls back cleanly before hoisting; `dart analyze` + `dart2js` pass.
- Non-identifier `"foo-bar"` vs `foo_bar` D-50 cross-key conflict (`P2c`): `"foo-bar"` emits `JS$foo_bar`, distinct from `foo_bar`; `dart analyze` + `dart2js` pass.
- `method` vs writable `property` D-50 conflict in `js_interop` (`P2f`): restated cleanly (`external void foo();`); `dart analyze` + `dart2js` pass.
- `readonly` mismatch in class+interface merge (`P4d`): `tsc --noEmit --strict` rejects with `TS2687`, so `dart_bindgen` rejecting it is correct.
- Class `get x`/`set x` accessor pair in class+interface merge (`P4e`): merged and compiled cleanly.
- `package:js` `Pair<U, T extends Base = any>` defaulted `dynamic` arg (`P8d1`): Dart accepts `dynamic` as a super-bounded type argument; `dart analyze` + `dart2js` pass.
- Local ambient `declare module` in `I-10` (`P7b`): `1.1.1` already reported it unresolved; not an `I-10` regression.
- Cross-file `I-04` watch invalidation (`probes3` 4a): matched cold build cleanly.
- Block-comment `*/` breakout and hostile `jsRoot` injection in both backends (`probes3` 2/2b): properly sanitized/escaped; `dart analyze` passes.

---

## 3. Coverage Table (Pass 3)

| Area | Files Read / Probed | Static | Runtime |
|---|---|---|---|
| Area 1: Resolution, Identities, Paths | `src/resolution/{identities,run,moduleHost,types,declarationFile}.ts`, `src/paths.ts`, `src/reporting/path.ts` | Line-by-line | Node + tsx probes (`P7`, `P7b`, `P10`, `P10b`) |
| Area 2: Exports, Routes, OVL, `js_interop` | `src/symbol/exports.ts` (all 857 lines), `src/engine/emitter/packagejs/{routes,publicNames,index}.ts`, `src/engine/emitter/jsinterop/{overloads,declarations,index,types,support,names}.ts`, `src/engine/semantic/names.ts` | Line-by-line | `dart analyze`, `dart2js`, Node, headless Chrome (`P1`–`P3b`, `P6`–`P6c`), `1.1.1` spot diffs |
| Area 3: `package:js` backend | `src/engine/emitter/packagejs/{declarations,types,library,program,support,text}.ts` | Line-by-line | `dart analyze`, `dart2js` (`P8a`–`P8g`) |
| Area 4: Public API & CLI | `src/api/*.ts` (all 11 files), `src/errors.ts`, `src/cli.ts`, `src/cliOptions.ts`, `src/cliWatch.ts`, `src/transpiler.ts`, `src/reporting/{format,linker,run}.ts`, `dist/*.d.ts` | Line-by-line | Tarball smoke test, `writeFiles`/`linkPackage` probes (`P10`, `P10b`) |
| Area 5: Watch mode | `src/watch.ts` (all 989 lines), `src/engine/phase/symbolGeneration.ts` | Line-by-line | `WatchSession` vs cold `Transpiler` differential probes (`P9a`–`P9c`, `P9a2`, `4a`–`4c`) |
| Area 6: Merging & Inferred types | `src/engine/semantic/{merge,globals,run,shape,types,keywords}.ts`, `src/engine/parser/type/{inferred,typeRefernce}.ts`, `src/engine/parser/{class,signature,variable}.ts` | Line-by-line | `tsc --noEmit --strict`, `dart analyze`, `dart2js` (`P4a`–`P4e`, `P5a`–`P5c`) |
| Area 7: Tests | `test/api/{parity-allowlist.json,parity,package,core,cli-boundary,browser,readme,generate,symlinks,identities,format,node,memory}.test.ts`, `test/decl/{pjs,export-dispatch,inferred-types}.test.ts`, `test/watch-differential.test.ts`, `test/jsinterop-backend.test.ts`, `test/stress.test.ts` | Line-by-line / targeted | `tsc --noEmit`, `tsc -p tsconfig.core.json --noEmit` |
| 26 real npm packages | `<the pinned 26 packages>` | — | **Blocked** (macOS `/tmp` cleanup left 0 files in `<the pinned 26 packages>` at Dec 25 00:00) |
