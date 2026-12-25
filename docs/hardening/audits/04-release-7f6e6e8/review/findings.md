# Audit Findings (`RC2`) — `dart_bindgen` 2.0.0 Candidate (`7f6e6e8`)

Every finding below is independently verified against commit `7f6e6e8`. Static and runtime evidence are stated separately. Minimal reproducers are stored under `repro/` in this audit folder.

---

### RC2-001: `--root-is-default` silently binds `<root>.<ClassName>` instead of `<root>` on dual default+named exports
Severity: critical   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/routes.ts:104-125 (planRoutes) at 7f6e6e8
Intent: D-58 (EXP-1 / I-16) and `README.md:252-255`: "With `--js-root R`, the option `--root-is-default` says the root's value is the module's default export itself: `export default X` binds `R`."
Evidence: Static: `computeRoutes` (`src/symbol/exports.ts:755`) sorts equal-length routes lexicographically by code unit, so for `export declare class MyLib {} export default MyLib;` the routes are `[["MyLib"], ["default"]]` because ASCII uppercase `'A'-'Z'` (65–90) sorts before `'d'` (100) for every PascalCase identifier. In `planRoutes` (`src/engine/emitter/packagejs/routes.ts:104-125`), stripping `"default"` when `rootIsDefault` is true shortens `["default"]` to `[]` (giving candidate paths `[["MyLib", "MyLib"], ["MyLib"]]`), and `planRoutes` selects `candidates[0]` without re-sorting by path length. Runtime: both `js_interop` and `package:js` emit `@JS("MyLib.MyLib")`, pass `dart analyze` and `dart2js` with 0 diagnostics, and then crash at runtime in both Node (`TypeError: Cannot read properties of undefined (reading 'ping')` at `init.G.MyLib.MyLib.ping()`) and headless Chrome (`Uncaught TypeError: Cannot read properties of undefined (reading 'ping')`).
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-001-root-is-default/lib.d.ts -o /tmp/audit04-001 --js-root MyLib --root-is-default` (inspect `/tmp/audit04-001/lib.dart` line 8: `@JS("MyLib.MyLib")`).
Falsification: Verified that without the named `export` keyword (`declare class MyLib {} export default MyLib;`), only route `["default"]` exists so `planRoutes` correctly emits `@JS("MyLib")` (which is why EXP-1's unit test in `test/decl/export-dispatch.test.ts:563` passed). Verified that adding `export` on the class (standard TS dual-export syntax) breaks both `js_interop` and `package:js`.
Consequence: Any UMD/script library whose `.d.ts` uses the common `export declare class Foo ... export default Foo;` pattern compiles cleanly under `dart analyze` and `dart2js` and crashes at runtime on first call when generated with `--root-is-default`.
Remediation direction: Re-sort candidate routes by path length (shortest first, then code-unit tie-breaker) after applying `rootIsDefault` rewriting in `planRoutes` (and/or prioritize the stripped default route `[]` over any 1-segment named route). Add regression tests for dual default+named exports in both targets.
Related: none

---

### RC2-002: Literal-keyed overloads (`OVL`) break barrel re-exports in `dart:js_interop`
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/publicNames.ts:127,154,168 (planPublicNames) at 7f6e6e8
Intent: D-57 (`OVL`), HD-18 (barrel public names), and D-14 (zero analyzer/compiler errors).
Evidence: Static: `src/engine/emitter/jsinterop/index.ts:346` computes literal-keyed overload names (`on_click`, `on_hover`) locally per library via `src/engine/emitter/jsinterop/overloads.ts` and never registers them back onto `ProgramIndex`. Meanwhile `planPublicNames` (`src/engine/emitter/packagejs/publicNames.ts:127,154,168`) calls `index.dartNameOf(facet)`, returning the semantic layer's numbered names (`on_1`, `on_2`). Runtime: on `a.d.ts` declaring `on(event: "click", ...)` and `on(event: "hover", ...)` re-exported by `index.d.ts` (`export { on } from "./a";`, `export { NS } from "./a";`, or `export default on;`), `a.dart` emits `on_click` and `on_hover`, while `index.dart` emits `export 'a.dart' show on_1, on_2;`. `dart analyze` fails with `undefined_shown_name` (`on_1`, `on_2`) and `undefined_function` (`on_click`) for consumers; `dart2js` fails compilation. Renamed re-exports (`export { on as listen } from "./a";`) also emit numbered `listen_1`/`listen_2` instead of literal names.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-002-ovl-barrel/index.d.ts -o /tmp/audit04-002` (inspect `/tmp/audit04-002/a.dart` vs `/tmp/audit04-002/index.dart`: `export 'a.dart' show on_1, on_2;`).
Falsification: Verified that `export * from "./a";` without `show` hides the mismatch until a conflict occurs (`RC2-004`), whereas explicit `export { on } from "./a"`, `export { NS } from "./a"`, and `export default on` all reproduce immediately in `dart analyze` and `dart2js`.
Consequence: Any `dart:js_interop` barrel re-exporting a literal-keyed overloaded function or namespace produces invalid Dart `show` clauses that fail analysis and break every downstream consumer.
Remediation direction: Resolve target-aware overload Dart names at program-index time (or pass a target-specific `dartNameOf` resolver into `planPublicNames` and `explicitExportOrigins`) so declaring libraries and barrels always agree on emitted names.
Related: `RC2-003`, `RC2-004`

---

### RC2-003: `export default X` / `export = X` barrels emit only the first facet, dropping overloads and dual-facet types (including in `three`)
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/publicNames.ts:122-133 (planPublicNames) at 7f6e6e8
Intent: D-59 (`EXP-3` / I-18, `EXP-4` / I-19) and HD-18: a barrel whose export is `export default X` or `export = X` re-exports the declaration under its Dart name(s).
Evidence: Static: for `record.kind === "assignment"`, `src/engine/emitter/packagejs/publicNames.ts:127` writes `const facet = symbol.facets.find((each) => each.emit);` and passes `[index.dartNameOf(facet)]` to `exportFrom`, discarding every other emitting facet of `symbol`. Runtime: (1) on overloaded `declare function on(e: number): void; declare function on(e: string): void; export default on;` re-exported via `index.d.ts`, `index.dart` emits `export 'a.dart' show on_1;` and silently drops `on_2`, failing consumer `dart analyze` (`undefined_function`) and `dart2js` in both `package:js` and `js_interop`; (2) on the in-repo Three.js corpus (`def_files/three/src/nodes/accessors/ModelNode.d.ts`, which has `export default Object3DNode;` for dual-facet value+type `Object3DNode`), generated `nodes/accessors/ModelNode.dart` emits `export 'Object3DNode.dart' show JS$Object3DNode;`, dropping the `Object3DNode` type facet.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-003-default-facets/index.d.ts -o /tmp/audit04-003 --target package:js` (and `pnpm dev -d def_files/three/src/Three.d.ts -o /tmp/audit04-three --target package:js --js-root THREE` -> inspect `nodes/accessors/ModelNode.dart`).
Falsification: Verified that single-facet symbols (`export default Konva` in `test/decl/export-dispatch.test.ts:643`) only have 1 emitting facet so the bug stays hidden there, while any overloaded function or dual-facet type+value symbol triggers it in both targets.
Consequence: Consumers importing a default/assignment barrel lose access to all subsequent function overloads and to the type half of dual value+type declarations (already affecting Three.js `ModelNode.dart`).
Remediation direction: Collect all emitting head facets of `symbol` (`symbol.facets.filter((each) => each.emit)`) and pass every emitted Dart name to `exportFrom`, using target-aware names so OVL overloads work too.
Related: `RC2-002`

---

### RC2-004: `explicitExportOrigins` (`EXP-2a`) keys by TS name instead of Dart names, dropping explicit re-exports of overloads, leading-`_`, and keywords
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/index.ts:154-174 (explicitExportOrigins) at 7f6e6e8
Intent: D-59 (`EXP-2a` / I-17): "A name an explicit `export { … }` list re-exports is exported from the declaration that list names, over any `export *` it disagrees with; the Dart `hide` lists follow the export graph."
Evidence: Static: `explicitExportOrigins` (`src/engine/emitter/packagejs/index.ts:154-174`) builds `Map<string, string>` keyed by raw TypeScript `element.name` (e.g. `"_helper"`, `"fn"`), while `resolveExports` (`index.ts:210-255`) queries `declared.get(dartName)` with emitted Dart names (`"JS$_helper"`, `"fn_1"`, `"fn_2"`, `"fn_a"`, `"JS$in"`, `"JS$Foo"`). Whenever the Dart name differs from the TS name, `explicitOrigin(dartName)` returns `undefined`. Runtime: (1) on `export * from "./a"; export * from "./b"; export { _helper, fn } from "./a";`, `index.dart` emits `export 'a.dart' hide JS$_helper, fn_1, fn_2; export 'b.dart' hide JS$_helper, fn_1, fn_2;` — hiding the explicitly exported names from BOTH files (confirmed in both `package:js` and `js_interop`); (2) on single star + explicit (`export * from "./a"; export { _helper } from "./b";`), `index.dart` emits only `export 'a.dart' hide JS$_helper;` and drops `export 'b.dart'` entirely because `formatExportDirective` drops directives whose `show` list empties after hiding. `dart analyze` and `dart2js` fail with `undefined_function`.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-004-explicit-hide/index.d.ts -o /tmp/audit04-004 --target package:js` (inspect `/tmp/audit04-004/index.dart`).
Falsification: Verified that simple unrenamed identifiers (`Thing` in `test/decl/export-dispatch.test.ts:593`) have `dartName === element.name` so existing tests pass, while any symbol whose Dart name differs from its TS name fails in both targets.
Consequence: Explicit barrel re-exports intended to override `export *` conflicts are silently hidden or deleted from the barrel library for overloaded functions, leading-underscore exports, Dart keywords, and dual facets.
Remediation direction: Resolve each `element.fqns` in `explicitExportOrigins` to every emitted Dart name of its emitting facets (using target-aware names for `js_interop` OVL) and record each Dart name against its origin file.
Related: `RC2-002`

---

### RC2-005: `js_interop` literal-keyed overload naming can collide with the owner extension type's own name
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/jsinterop/overloads.ts:242-255 (nameMemberOverloads) at 7f6e6e8
Intent: D-57 (`OVL`): "A key that is empty, not an identifier after conversion, a reserved word, or equal to another name of the type ... falls back to the numbered name." Also HD-28 / `CA-05` and D-14.
Evidence: Static: `nameMemberOverloads` (`src/engine/emitter/jsinterop/overloads.ts:242-255`) populates `taken` from `memberNames`, `inheritedNames`, and `restatedNames`, but never adds the owning extension type's own Dart name (`owner.dartName`). Runtime: for `export declare class Foo_bar { Foo(k: "bar"): void; Foo(k: "baz"): void; }`, `dart_bindgen` emits `external void Foo_bar(String k);` inside `extension type Foo_bar`. `dart analyze` fails with `constructor_with_return_type` and `duplicate_constructor`; `dart2js` fails compilation.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-005-ovl-owner-name/a.d.ts -o /tmp/audit04-005` (inspect `/tmp/audit04-005/a.dart` lines 9–12, then run `dart analyze`).
Falsification: Verified that non-colliding owner names (`class Foo` with `Foo(k: "bar")`) compile cleanly as `Foo_bar`, while `class Foo_bar` (or `interface Foo_bar`) produces an illegal method named identically to the extension type.
Consequence: Any class or interface where `<method>_<literal>` matches the enclosing type's Dart name produces syntactically/semantically invalid Dart that fails analysis and compilation.
Remediation direction: Include the owning extension type's Dart name in `taken` inside `nameMemberOverloads` (for both instance and static method groups), so colliding candidates fall back to their numbered name.
Related: none

---

### RC2-006: `js_interop` inherited member conflict detection (`D-50`) still groups by JS key first, missing cross-key Dart name collisions
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/jsinterop/declarations.ts:820-845,909-943 (visibleMembers, conflictingMembers) at 7f6e6e8
Intent: D-50 (`I-08`): "an extension type restates every Dart member name that two or more of its supertypes provide from different declarations and that the type does not declare itself, counted per Dart name, not per JavaScript key."
Evidence: Static: `visibleMembers` (`src/engine/emitter/jsinterop/declarations.ts:820-845`) collects inherited members bucketed by JavaScript key first, and `conflictingMembers` (`declarations.ts:909-943`) only detects conflicts within each JS-key bucket. When two supertypes emit the same Dart member name from two different JS keys — either via OVL (`A.on(e: "click")` -> `on_click` vs `B.on_click()`) or via numbered overloads without OVL (`A.foo(x: number); A.foo(x: string)` -> `foo_1` vs `B.foo_1()`) — they sit in separate buckets and are never restated on `C extends A, B`. Runtime: `a.dart` emits `extension type C._(JSObject _$C) implements A, B, JSObject {}` with no restatements; `dart analyze` fails with `extension_type_inherited_member_conflict` for both `on_click` and `foo_1`, and `dart2js` fails compilation.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-006-d50-cross-key/a.d.ts -o /tmp/audit04-006` (inspect `/tmp/audit04-006/a.dart` line 24 and run `dart analyze`).
Falsification: Verified that non-identifier `"foo-bar"` vs `foo_bar` (`P2c`) does not collide because `"foo-bar"` becomes `JS$foo_bar`, and same-JS-key `A.foo()` vs `B.foo: number` (`P2f`) is properly restated. Cross-JS-key collisions (`on_click` from `on`, `foo_1` from `foo`) consistently fail.
Consequence: Extension types inheriting colliding Dart member names from distinct JS keys fail `dart analyze` and `dart2js` compilation with `EXTENSION_TYPE_INHERITED_MEMBER_CONFLICT`.
Remediation direction: Group inherited providers in `conflictingMembers` directly by resolved emitted Dart member name (including OVL names and `_N` overload suffixes) across all supertypes rather than bucketing by JS key first.
Related: `RC2-005`

---

### RC2-007: `mergeClassInterface` (`I-20`) ignores `isStatic` and rejects `public` modifier, splitting valid TS merges into `Box` / `Box_2`
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/semantic/merge.ts:176-188,639-657 (mergeClassInterface, mergeNamedMembers) at 7f6e6e8
Intent: D-60 (`I-20`): "An interface and a class of one name are one Dart type, merged by TypeScript's declaration-merging rule (TS2428)."
Evidence: Static: `mergeNamedMembers` (`src/engine/semantic/merge.ts:639-657`) indexes `byName` solely by `member.jsName ?? member.name`, ignoring `member.isStatic`, and rejects any pair where `existing.visibility !== member.visibility` (where a class property with explicit `public` has `visibility: "public"` while an interface property has `visibility: undefined`). Runtime: verified with `tsc --noEmit --strict` (TypeScript 6.0.2) that TypeScript ACCEPTS all three shapes: (1) class `static tag: number` + interface `tag: string`, (2) class with BOTH `static count: number; count: number;` + unrelated interface `extra: string`, and (3) class `public x: number` + interface `x: number`. `dart_bindgen` rejects all three with `DECLARATION_MERGE_CONFLICT` + `UNSUPPORTED_DECLARATION_GROUP`, splitting each into `Name` and `Name_2`.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-007-i20-merge/a.d.ts -o /tmp/audit04-007` (observe 6 semantic diagnostics and `StaticClash_2`, `OwnStaticAndInstance_2`, `PublicMod_2` in `/tmp/audit04-007/a.dart`).
Falsification: Verified with `tsc --noEmit --strict` that `readonly` mismatch (`class { x: number }` + `interface { readonly x: number }`, `P4d`) IS rejected by `tsc` (`TS2687`), so rejecting `readonly` mismatch is correct. Verified that class `get x`/`set x` accessors (`P4e`) merge cleanly.
Consequence: Any real library whose class declares both a static and instance property of the same name (even unrelated to the merged interface), declares a static matching an interface instance property, or writes `public` on a merged property fails to merge and reverts to the broken split-type (`Name`/`Name_2`) output that I-20 was designed to eliminate.
Remediation direction: Key `byName` in `mergeNamedMembers` by `(member.isStatic ? "static" : "instance") + "\0" + (member.jsName ?? member.name)`, and normalize `visibility ?? "public"` when comparing property modifiers.
Related: none

---

### RC2-008: Watch mode violates D-16 when a symlinked dependency directory (`node_modules/pkg`) is removed while its target remains
Severity: high   Confidence: confirmed
Category: implementation
Where: src/watch.ts:190-217 (WatchSession.build) at 7f6e6e8
Intent: D-16 (watch rebuild equals cold build byte for byte), I-09 (pnpm symlinked `node_modules`), and I-11 (deleted dependencies leave watch output).
Evidence: Static: when a symlinked package directory `proj/node_modules/pkg -> store/pkg` is deleted while `store/pkg/index.d.ts` still exists (the normal pnpm uninstall/update scenario), `WatchSession.build([proj/node_modules/pkg/index.d.ts])` calls `this.run.canonicalOf(resolve(file))`. Because the symlink is gone and `identities` only indexed `inputDirectories` (`proj/`), `canonicalOf` returns the symlink path `proj/node_modules/pkg/index.d.ts`. At `src/watch.ts:195`, `(project.getSourceFile(file) !== undefined) !== existsSync(file)` evaluates `false !== false` (`false`) because the loaded `SourceFile` is keyed under `store/pkg/index.d.ts` while `existsSync(proj/node_modules/pkg/index.d.ts)` is `false`. Consequently `this.run.invalidateResolutions()` is never called, `deleted` is empty, `main.d.ts` keeps its cached resolution to `store/pkg/index.d.ts`, and `store/pkg/index.dart` remains in output forever. Runtime: `run-api-repros.ts rc2-008` confirms incremental build emits 2 files (`main.dart` importing `store/pkg/index.dart`, `unresolved: 0`) while a cold build emits 1 file (`main.dart` with `typedef Dep = JSAny?;`, `unresolved: 1`).
Reproduction: `pnpm exec tsx audit/04-release-7f6e6e8/repro/run-api-repros.ts rc2-008`
Falsification: Verified that deleting a non-symlinked dependency (`test/watch-differential.test.ts` I-11 tests) and deleting a direct file symlink inside `proj/` (`probes3` 4b) match cold builds; only deleting a symlinked dependency directory whose canonical target lives outside `proj/` triggers the divergence.
Consequence: In `--watch` mode under pnpm or linked workspaces, removing a dependency leaves stale generated libraries and broken imports until watch is restarted.
Remediation direction: Always invalidate module resolutions (and clear any stale `canonicalCache` entries) whenever a reported changed path does not exist on disk — even if `project.getSourceFile(file)` is `undefined` — and record symlinked dependency directories in `identities` so deleted symlinked paths map back to their previously loaded canonical `SourceFile`.
Related: `RC2-009`

---

### RC2-009: Watch mode `StatementCache` replays stale `I-04` inferred types when a sibling value in the same file changes
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/phase/symbolGeneration.ts:154-158 (valueTokensOf) at 7f6e6e8
Intent: D-16 (watch rebuild equals cold build byte for byte) and D-53 (`I-04`: initialized declarations take the checker's type).
Evidence: Static: `valueTokensOf` (`src/engine/phase/symbolGeneration.ts:154-158`) only returns all identifiers for enum declarations and matches `/\btypeof\s+([A-Za-z_$][\w$]*)/g` for every other statement. A class/variable/function statement containing an `I-04` initializer (`export declare class Box { readonly x = V; }`) has `valueTokens = Set {}` because it uses `= V` rather than `typeof V`. When `export const V = 1;` is edited to `export const V = "hello";` in the same file, `V` stays in both `oldDeclared` and `newDeclared` (`touched = Set {}`), `changedValues = Set { "V" }`, and `Box`'s cache entry is falsely judged `reusable` because `entry.valueTokens.has("V")` is `false`. Runtime: `run-api-repros.ts rc2-009` confirms the incremental watch build emits stale `external num get x;` while the cold build emits `external String get x;`.
Reproduction: `pnpm exec tsx audit/04-release-7f6e6e8/repro/run-api-repros.ts rc2-009`
Falsification: Verified that cross-file `I-04` edits (`a.d.ts` exporting `V` imported by `b.d.ts`, `probes3` 4a) DO invalidate properly because cross-file interface changes regenerate importers; the bug is specific to same-file `StatementCache` replay.
Consequence: Editing a constant, enum, or namespace value in watch mode silently leaves same-file initialized members with stale Dart types until watch restarts.
Remediation direction: Include identifier tokens from initializer expressions (or any statement containing `=`) in `valueTokensOf` (similar to enum declarations), so changes to any sibling `isValueLike` declaration invalidate statements whose inferred types depend on it.
Related: `RC2-008`

---

### RC2-010: `package:js` `overrideBounds` (`D-61`) fails `dart analyze` and `dart2js` on 3-level chains, differing bounds, and missing bounds
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/declarations.ts:1049-1079 (overrideBounds) at 7f6e6e8
Intent: D-44, D-48 rule 6, and D-61: "Dart requires an override's type-parameter bounds to match the overridden method's."
Evidence: Static: `overrideBounds` (`src/engine/emitter/packagejs/declarations.ts:1049-1079`) checks only the nearest ancestor's unmutated IR (`droppedBound(nearest.typeParameters)`), ignoring (1) earlier ancestors whose dropped bound caused an intermediate class to drop its bound at emit time without mutating its IR (`Base.f<T extends number>` -> `Mid.f<T extends Box>` [dropped to `<T>`] -> `Sub.f<T extends Box>` [kept `<T extends Box>`!]), (2) differing kept bounds (`Base2.g<T extends Animal>` -> `Sub2.g<T extends Dog>`), and (3) a missing bound overriding a kept bound (`Base2.h<T extends Animal>` -> `Sub2.h<T>`). Runtime: all three fail `dart analyze` (`invalid_override`) and `dart2js` compilation (`Declared bound ... doesn't match the bound ... on overridden method`).
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-010-pjs-override-bounds/a.d.ts -o /tmp/audit04-010 --target package:js` (run `dart analyze` on `/tmp/audit04-010/a.dart`).
Falsification: Verified that 2-level `Base<T extends number>` -> `Mid<T extends Box>` works as tested in I-20; adding a 3rd level (`Sub extends Mid`) or differing/missing bounds breaks compilation immediately.
Consequence: Generated `package:js` classes with 3-level generic method overrides or subtype/unbounded generic overrides fail to analyze and compile.
Remediation direction: Compute effective emitted bounds transitively along the full ancestor chain (not just `nearest`'s raw IR), and make overriding methods adopt the overridden method's effective emitted bound (or omit the bound when any ancestor omitted it), recording a doc comment when the bound differs from TypeScript.
Related: `RC2-011`

---

### RC2-011: `package:js` `widenToBound` fails `dart analyze` and `dart2js` on nullable type arguments and non-conforming defaults
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/types.ts:103-105,154-169 (emitTypeReference, widenToBound, provablyWithin) at 7f6e6e8
Intent: D-44 and D-48 rule 6: "A type argument that is not provably a nominal subtype of its bound ... is widened to the bound (`BOUND_WIDENED`)."
Evidence: Static: (1) `provablyWithin` (`src/engine/emitter/packagejs/types.ts:154-169`) checks assignability without verifying nullability, accepting `Base | null` (`Base?`) as within non-nullable bound `Base`; (2) `emitTypeReference` (`types.ts:103-105`) calls `widenToBound` only on explicit `type.typeArguments`, skipping defaulted type arguments filled from `target.typeParameters[i].default`. Runtime: `Box<Base | null>` emits `Box<Base?>` and `Pair<string>` (with `Pair<U, T extends Base = Other>`) emits `Pair<String, Other>`; both fail `dart analyze` (`type_argument_not_matching_bounds`) and `dart2js` compilation.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-011-pjs-widen-bounds/a.d.ts -o /tmp/audit04-011 --target package:js` (run `dart analyze` on `/tmp/audit04-011/a.dart`).
Falsification: Tested `Pair<U, T extends Base = any>` (`P8d1`): emits `Pair<String, dynamic>`, which passes `dart analyze` and `dart2js` because Dart permits `dynamic` as a super-bounded type argument; non-conforming concrete defaults (`= Other`) and nullable arguments (`Base | null`) fail.
Consequence: Generated `package:js` output containing nullable type arguments or non-conforming default type arguments against bounded generics fails analysis and compilation.
Remediation direction: Reject nullable type arguments in `provablyWithin` whenever the bound is non-nullable, and run `widenToBound` on defaulted type arguments as well as explicit ones.
Related: `RC2-010`, `RC2-016`

---

### RC2-012: `package:js` `MEMBER_KIND_CONFLICT` fails on 3-level chains, silently shadows existing `JS$name`, and over-renames overloads
Severity: high   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/declarations.ts:520-590 (decideHeritage) at 7f6e6e8
Intent: D-44, D-48 rule 1, and D-49 point 5 (`MEMBER_KIND_CONFLICT`).
Evidence: Static: when `Sub extends Base` renames property `foo` to `JS$foo` to avoid clashing with `Base.foo()`, `Sub`'s `memberKinds` still records `foo` as `"property"`, hiding `Base`'s `"method"` from `Sub2 extends Sub`. Runtime: (1) `Sub2` emits unrenamed `external num get foo;` which collides with `Base.foo()`, failing `dart analyze` (`conflicting_field_and_method`) and `dart2js` compilation; (2) when `SubShadow extends BaseShadow` already declares `JS$bar()`, the renamed `bar()` is emitted as `JS$bar()` in `extension SubShadowExtension` and silently shadowed by `SubShadow.JS$bar()`, making JS `"bar"` unreachable; (3) overloaded methods `foo(a: number); foo(a: string)` over `Base.foo: number` are already named `foo_1`, `foo_2` in Dart yet still get superfluously renamed `JS$foo_1`, `JS$foo_2` with misleading `MEMBER_KIND_CONFLICT` diagnostics.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-012-pjs-3level-kind/a.d.ts -o /tmp/audit04-012 --target package:js` (run `dart analyze` on `/tmp/audit04-012/a.dart`).
Falsification: Verified that 2-level `Base.foo()` -> `Sub.foo: number` (`test/decl/pjs.test.ts:53`) passes, while adding a 3rd level (`Sub2 extends Sub`) fails immediately.
Consequence: 3-level inheritance chains with a method/property kind flip fail Dart compilation; colliding `JS$name` members silently call the wrong JS member at runtime.
Remediation direction: Keep the ancestor's kind (not the renamed extension member's kind) in the class's effective member-kind map for subclasses; check against emitted Dart names (avoiding superfluous renames on `foo_1`/`foo_2`); disambiguate `JS$name` against existing class members.
Related: none

---

### RC2-013: Path traversal in `writeFiles` and `linkPackage`, plus cross-drive Windows `GeneratedFile.path` escape
Severity: high   Confidence: confirmed
Category: security
Where: src/api/node.ts:126 (writeFiles) at 7f6e6e8
Intent: D-40 (`dart_bindgen` and `dart_bindgen/node` contracts): `writeFiles` writes *under* `directory`; `linkPackage` refuses files landing outside the package; `GeneratedFile.path` is relative to `basePath`.
Evidence: Static & Runtime (`run-api-repros.ts rc2-013`):
1. `writeFiles` (`src/api/node.ts:126`) computes `path.join(root, ...file.path.split("/"))` without checking `isInside(root, target)` or rejecting `..`/rooted paths. Passing `{ path: "../escaped.dart", content: "// escaped\n" }` creates `escaped.dart` outside `outDir`.
2. `linkPackage` (`src/api/memory.ts:116`) checks `/^(@[^/\s]+\/)?[^/\s]+$/` and `name === "." || name === ".."`, missing scoped names whose package segment is `".."` or `"."`. `linkPackage(fs, "@scope/..", { "evil.d.ts": "..." })` succeeds and writes `/node_modules/evil.d.ts` outside any package directory.
3. Cross-drive Windows dependency (`C:/proj/main.d.ts` importing `D:/lib/dep.d.ts` via `tsconfig.json` `paths`) produces `GeneratedFile.path = "D:/lib/dep.dart"` (an absolute path with drive letter, violating `GeneratedFile.path` contract and breaking or escaping `writeFiles` on Windows).
Reproduction: `pnpm exec tsx audit/04-release-7f6e6e8/repro/run-api-repros.ts rc2-013`
Falsification: Verified that `linkPackage(fs, "pkg", { "../evil.d.ts": "" })` and `linkPackage(fs, "..", ...)` throw `DartBindgenError` as tested in `test/api/memory.test.ts:68-78`, while `"@scope/.."` and `writeFiles` `../` bypass validation completely.
Consequence: Callers passing untrusted or cross-root `OutputFile` lists to `writeFiles` can write arbitrary files outside the target directory; callers passing untrusted package names to `linkPackage` can overwrite arbitrary files under `/node_modules/`; Windows cross-drive dependencies emit unwriteable/escaping paths.
Remediation direction: In `writeFiles`, validate every `file.path` is relative and `isInside(root, target)` before creating directories or writing, throwing `DartBindgenError` otherwise. In `linkPackage`, check each segment of `name` (split by `/`) against `"."` and `".."` (and reject empty scope names like `"@/pkg"`). In `deriveOutputPath`, map external/cross-drive dependencies under a contained relative folder or reject them explicitly.
Related: `RC2-019`

---

### RC2-014: Module-level mutable `activeProgram` in `package:js` emitter violates D-20 and retains `ProgramIndex`
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/declarations.ts:103-112 (activeProgram, setActiveProgram) at 7f6e6e8
Intent: D-20: "No module-level mutable state. Every pass takes explicit state; two transpiler runs in one process cannot see each other's state."
Evidence: Static: `src/engine/emitter/packagejs/declarations.ts:103` declares `let activeProgram: object | undefined;` and `setActiveProgram` mutates it during `packagejs/index.ts` emission without clearing it in a `finally` block. After `generate()` finishes, the entire `ProgramIndex` graph remains pinned in module memory indefinitely, and any error or interleaved call sees stale module state.
Reproduction: Static inspection of `src/engine/emitter/packagejs/declarations.ts:103-112` and its call site in `src/engine/emitter/packagejs/index.ts`.
Falsification: Verified `package:js` emission is synchronous within a single library loop today (so two concurrent `await generate()` calls only interleave at async boundaries before emission), which limits active race exposure; however the D-20 violation and post-run memory retention of `ProgramIndex` hold unconditionally.
Consequence: Direct violation of D-20; retains the full last `ProgramIndex` (large on corpora like three.js or cesium) in memory for the lifetime of the Node process or browser tab.
Remediation direction: Remove `activeProgram` and pass `ProgramIndex` explicitly via `EmitContext` (or at minimum clear it in `try/finally`, though passing through context satisfies D-20 cleanly).
Related: none

---

### RC2-015: Direct class `extends` cycle in `package:js` bypasses `HERITAGE_CYCLE` and fails Dart compilation
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/declarations.ts:470-520 (decideHeritage) at 7f6e6e8
Intent: D-48 rule 2 (`HERITAGE_CYCLE`) and D-14.
Evidence: Static: in `decideHeritage`, the `admit` helper accepts `via === "extends"` clauses before evaluating cycle `refusal`, so a direct mutual class inheritance cycle (`declare class A extends B {} declare class B extends A {}`) skips `HERITAGE_CYCLE`. Runtime: emits `class A extends B` and `class B extends A` with 0 diagnostics; `dart analyze` fails (`recursive_interface_inheritance`) and `dart2js` fails compilation (`'A' is a supertype of itself`).
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-015-pjs-extends-cycle/a.d.ts -o /tmp/audit04-015 --target package:js` (run `dart analyze` on `/tmp/audit04-015/a.dart`).
Falsification: Verified that TypeScript itself rejects direct class cycles with semantic error `TS2506`, but `dart_bindgen` only rejects syntax errors (HD-13) and already guards interface/`Partial` cycles (`test/decl/pjs.test.ts:69`) with `HERITAGE_CYCLE`.
Consequence: Malformed or generated declarations containing a class `extends` cycle silently emit uncompilable Dart with no `HERITAGE_CYCLE` diagnostic.
Remediation direction: Run the cycle check before unconditionally admitting `via === "extends"` in `decideHeritage`, dropping the cyclic `extends` edge with `HERITAGE_CYCLE`.
Related: `RC2-012`

---

### RC2-016: `package:js` `planPublicNames` silently drops `BOUND_WIDENED` diagnostics on renamed re-exports
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/index.ts:313 (emitLibrary) at 7f6e6e8
Intent: D-09 ("nothing is ever degraded silently") and D-48 rule 6 / D-49 point 8 (every bound widening emits a `BOUND_WIDENED` diagnostic).
Evidence: Static: `packagejs/index.ts:313` passes a context into `planPublicNames` where widened types append to `context.notes`, but `emitLibrary` never drains `context.notes` into the barrel library's diagnostics. Runtime: on `export { make as create } from "./a";` where `make(b: Box<string>)` widens `string` to `Base`, `index.dart` emits `external void create(Box<Base /* TypeScript: string */> b);` while `index.dart` reports 0 diagnostics (`res.files.find(f => f.path === "index.dart").diagnostics` is `[]`, and `-l` reports diagnostics only for `a.dart`).
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-016-pjs-dropped-diag/index.d.ts -o /tmp/audit04-016 --target package:js -l` (observe `a.dart: 1 backend diagnostic(s)` and 0 diagnostics for `index.dart` even though `index.dart` contains `/* TypeScript: string */`).
Falsification: Verified that `a.dart` itself does emit `BOUND_WIDENED` for `make`, confirming `emitTypeReference` populates `context.notes` properly and only the barrel `planPublicNames` call site omits draining them.
Consequence: Barrel libraries that emit widened re-export bindings silently omit `BOUND_WIDENED` diagnostics from `GeneratedFile.diagnostics` and `-l`/`-lv` reports.
Remediation direction: Drain `context.notes` collected during `planPublicNames` into the barrel library's diagnostic list (with `code: "BOUND_WIDENED"`).
Related: `RC2-011`

---

### RC2-017: `I-04` (`D-53`) inferred-type lowering degrades `bigint`, `null`, `undefined`, and strict optional-property unions
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/parser/type/inferred.ts:118-136 (lowerInferredType) at 7f6e6e8
Intent: D-53 (`I-04`): "takes the type the TypeScript checker gives it, lowered as a written type would be." Also D-10 ("never degrade a type that Dart can represent").
Evidence: Static: `lowerInferredType` (`src/engine/parser/type/inferred.ts:118-136`) checks string/number/boolean/enum/literal types and falls through to `unsupportedOf(resolved.getText())`, omitting `resolved.isBigInt()`, `isNull()`, `isUndefined()`, and union decomposition (such as `boolean | undefined` produced by the checker for `flag? = true` when `--tsconfig` sets `strict: true` / `strictNullChecks: true`). Runtime: on `repro/rc2-017-i04-gaps/a.d.ts` with `strict: true` tsconfig, explicit annotations emit `JSBigInt`, `bool?`, `JSAny?`, `JSAny?`, whereas equivalent inferred declarations emit `UnrepresentableBigint`, `UnrepresentableBooleanUndefined`, `UnrepresentableNull`, and `UnrepresentableUndefined` (all `= JSAny?`).
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-017-i04-gaps/a.d.ts -p audit/04-release-7f6e6e8/repro/rc2-017-i04-gaps/tsconfig.json -o /tmp/audit04-017` (compare `expBig`/`expFlag` vs `infBig`/`infFlag`/`n`/`u` in `/tmp/audit04-017/a.dart`).
Falsification: Verified that explicit `symbol` also emits `UnrepresentableSymbol` in `js_interop` (so `symbol` is NOT an I-04 gap), whereas `bigint`, `null`, `undefined`, and `boolean | undefined` all have direct Dart representations when written explicitly (`JSBigInt`, `JSAny?`, `bool?`).
Consequence: Users running with `--tsconfig` (`strict: true`) or initialized `bigint`/`null`/`undefined` declarations get spurious `Unrepresentable*` typedef degradations for representable Dart types.
Remediation direction: Handle `isBigInt()`, `isNull()`, `isUndefined()`, and nullable unions (`T | undefined` / `T | null`) in `lowerInferredType` to match explicit type lowering.
Related: none

---

### RC2-018: `OVL` (`D-57`) `keyLiterals` fails to skip a parameter position with a single repeated literal
Severity: medium   Confidence: confirmed
Category: IVI
Where: src/engine/emitter/jsinterop/overloads.ts:75-86 (keyLiterals) at 7f6e6e8
Intent: D-57 (`OVL`) and `docs/milestones/OVL.md`: "the first parameter position that carries distinct string-literal types across at least two overloads of the group."
Evidence: Static: `keyLiterals` (`src/engine/emitter/jsinterop/overloads.ts:75-86`) selects the first parameter position where `literals.filter((v) => v !== undefined).length >= 2`, checking total literal count rather than distinct literal count (`new Set(literals.filter(...)).size >= 2`). Runtime: for `on(kind: "ev", name: "click")` and `on(kind: "ev", name: "hover")`, it locks onto position 0 (`["ev", "ev"]`), finds every key collides with `"ev"`, and falls back to `on_1`, `on_2` instead of advancing to position 1 to emit `on_click`, `on_hover`.
Reproduction: `pnpm dev -d audit/04-release-7f6e6e8/repro/rc2-018-ovl-distinct-pos/a.d.ts -o /tmp/audit04-018` (inspect `/tmp/audit04-018/a.dart`: emits `on_1`, `on_2`).
Falsification: Verified that when position 0 is a non-literal (`kind: string`), `keyLiterals` advances to position 1 and emits `on_click`, `on_hover`. Only when position 0 holds an identical literal across >=2 overloads does it fail to advance.
Consequence: Overload groups with a constant tag/category string literal in an earlier parameter and distinguishing event/mode literals in a later parameter lose literal naming and stay numbered.
Remediation direction: Require at least 2 distinct literal values (`new Set(literals.filter((v) => v !== undefined)).size >= 2`) before selecting a parameter position in `keyLiterals`.
Related: `RC2-002`, `RC2-005`

---

### RC2-019: Path, identity, empty `MemoryFileSystem`, and Windows CLI path-display defects
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/paths.ts:58 (join) at 7f6e6e8
Intent: D-40 (core POSIX/drive/UNC path rules), D-51 (file identities), and WFX-2 / I-13 ("one spelling per path in CLI output").
Evidence:
1. Runtime (`src/paths.ts:58`, `join`): `join("//server/share", "a")` returns `"//server/sharea"` (omits `/` after a UNC root without trailing slash).
2. Runtime (`src/resolution/identities.ts:76`, `canonicalOf`): `current.slice(parent.length + 1)` assumes `parent` has no trailing `/`. When `parent` is a root ending in `/` (e.g. Windows drive `"c:/"` mapped by `realpath` to `"C:/"`), `canonicalOf("c:/proj/missing.d.ts")` slices past `'p'` and returns `"C:/roj/missing.d.ts"`.
3. Runtime (`src/api/memory.ts`, `createMemoryFileSystem`): `createMemoryFileSystem({}).directoryExists("/")` returns `false` because `"/"` is only inserted when a file is written.
4. Static (`src/reporting/path.ts:28-34`, `nativePathsInLine`, guarded by `process.platform === "win32"`): splits `line` on `" "`, so `"error at C:/Program Files/my app/a.d.ts:1:1"` converts `"C:/Program"` to `"C:\\Program"` while leaving `"Files/my"` and `"app/a.d.ts:1:1"` with forward slashes (mixed separators in one path — violating I-13) and rewrites `"///"` tokens to `"\\\\\\"`.
Reproduction: `pnpm exec tsx audit/04-release-7f6e6e8/repro/run-api-repros.ts rc2-019` (items 1–3); static inspection of `src/reporting/path.ts:28-34` (item 4).
Falsification: Verified that `join("//server/share/", "a")` (with trailing slash) and `createMemoryFileSystem({ "/a.d.ts": "" }).directoryExists("/")` return expected results; the edge cases above all fail deterministically.
Consequence: Corrupts UNC paths and lowercase-drive deleted paths on Windows; breaks callers probing `directoryExists("/")` on an empty memory FS; prints mixed-separator Windows paths on directories containing spaces (e.g. `C:\Program Files\...`).
Remediation direction: Fix UNC separator handling in `src/paths.ts:join`; slice by `parent.endsWith("/") ? parent.length : parent.length + 1` in `identities.ts:76`; seed `directories.add("/")` in `createMemoryFileSystem`; replace space-splitting in `nativePathsInLine` with path-aware conversion (or pass structured paths through `displayPath`).
Related: `RC2-013`

---

### RC2-020: User-facing `README.md` has three direct factual contradictions of `2.0.0` behavior
Severity: medium   Confidence: confirmed
Category: IVI
Where: README.md:496,519,652-654 at 7f6e6e8
Intent: Accurate `2.0.0` landing-page documentation for npm and GitHub users.
Evidence:
1. Static (`README.md:519`): states "the package:js output, held to v1's, compiles for 9 of them", directly contradicting `README.md:55`, `README.md:579`, `CHANGELOG.md:46`, and D-44 (all 26 compile).
2. Static (`README.md:652-654`, under "Known limitations (`package:js`)"): states "Initialized members: a member declared with an initializer (`readonly label = \"x\";`) is typed `dynamic` (`I-04`)", directly contradicting `README.md:47`, `CHANGELOG.md:55`, and D-53.
3. Static + Runtime (`README.md:496`): states "leading-underscore exports (`_helper`) become public `$`-prefixed names (`$helper` with `@JS(\"_helper\")`)". Runtime check of `export declare function _helper(): void;` (and `_Box`, `_Opt`, `_val`, `_Alias`) under `--target js_interop` emits **`JS$_helper`** (via `src/engine/semantic/keywords.ts:120`), NOT `$helper`; `$`-prefixing (`$on_a`, `$num_1`) occurs only on overloaded leading-`_` functions whose semantic overload names bypassed `legalDartName`.
Reproduction: Inspect `README.md` lines 496, 519, and 652–654; run `pnpm exec tsx -e 'import { createMemoryFileSystem, generate } from "./src/api/index"; (async () => { const r = await generate({ fileSystem: createMemoryFileSystem({ "/p/a.d.ts": "export declare function _helper(): void;" }), inputs: ["/p/a.d.ts"], target: "js_interop" }); console.log(r.files[0].content); })();'` (prints `JS$_helper`).
Falsification: Tested all 5 declaration kinds (`function`, `class`, `interface`, `const`, `type`) with leading `_` in `js_interop`; all 5 emit `JS$_*`, confirming `README.md:496`'s `_helper -> $helper` claim is false.
Consequence: Users reading the npm/GitHub README before upgrading to `2.0.0` are given contradictory claims about `package:js` compatibility, `I-04`, and generated Dart symbol names.
Remediation direction: Update `README.md:519` to 26 of 26, remove the stale `I-04` bullet at `README.md:652-654`, and fix `README.md:496` (or align code and docs on `JS$_*` vs `$*` for leading-underscore exports).
Related: `RC2-023`

---

### RC2-021: Production `minimatch@10.2.6` carries two moderate advisories (now patchable via `@ts-morph/common@0.29.1`); devDependencies carry 1 critical and 2 high advisories
Severity: medium   Confidence: confirmed
Category: security
Where: pnpm-lock.yaml:1666 (@ts-morph/common@0.29.0 -> minimatch@10.2.6) at 7f6e6e8
Intent: HD-12 (dependency vulnerability management) and `CA-20` deferral trigger ("revisit when ts-morph widens the range").
Evidence: Runtime (`pnpm audit --json` and `pnpm --prod audit --json`):
- Production (`ts-morph@27.0.2 > @ts-morph/common@0.29.0 > minimatch@10.2.6`): (1) `GHSA-g3hv-75wg-m249` / `CVE-2026-118764` (moderate, globparts DoS — previously deferred in `CA-20`), AND (2) **new** `GHSA-c859-jr93-m5j4` (moderate, `minimatch.escape()` mismatch). `pnpm audit` reports `@ts-morph/common@0.29.1` resolves BOTH advisories.
- Dev-only (not shipped in tarball): `vite@7.3.7` critical `GHSA-p4f5-76q4-ffq7` (network-exposed dev server RCE), `jsdom > ws@8.22.1` high `GHSA-37g9-w4hg-h9qr` (`CVE-2026-140009`), `jsdom > parse5@7.3.0` high `GHSA-wp8c-jm64-5g84`.
Reproduction: `pnpm --prod audit --json` and `pnpm audit --json`.
Falsification: Verified `vite`, `ws`, and `parse5` are devDependencies excluded from the published npm tarball (`npm pack --dry-run`), while `minimatch` IS a transitive runtime dependency of `dart_bindgen` via `ts-morph`.
Consequence: Shipped `dart_bindgen` installs pull two moderate `minimatch` advisories despite a patch-level fix being available in `@ts-morph/common@0.29.1`; dev environments pull critical/high advisories in `vite`/`jsdom`.
Remediation direction: Update lockfile (`@ts-morph/common@0.29.1`, `ws@8.23.4`, and patched `vite`/`parse5` if compatible with `vitest`/`jsdom`), re-run `pnpm audit` and the full gate, and update `CA-20` in `docs/hardening/findings.md`.
Related: `CA-20` (deferral trigger fired)

---

### RC2-022: Browser-bundle guard test `test/api/package.test.ts:75` ignores side-effect and dynamic imports
Severity: low   Confidence: confirmed
Category: implementation
Where: test/api/package.test.ts:73-79 at 7f6e6e8
Intent: D-40: automated guard ensuring `dist/index.js` and its chunks import zero Node built-ins.
Evidence: Static: `test/api/package.test.ts:73-75` matches `/\bfrom\s+["']([^"']+)["']|\bimport\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g` (3 capture groups), then destructures `for (const [, specifier] of text.matchAll(...))`, discarding groups 2 (`import "node:fs"`) and 3 (`import("node:fs")`). Any side-effect or dynamic Node built-in import added to a core chunk would silently pass this test.
Reproduction: Static inspection of `test/api/package.test.ts:73-79`.
Falsification: Inspected the built `/tmp/audit04-pack/dist/index.js` and chunks directly — no Node built-ins are currently imported, so this is a test-blindness defect rather than a live leak.
Consequence: Future regressions adding `import("fs")` or `import "node:..."` to a core chunk would not be caught by `package.test.ts`.
Remediation direction: Destructure all three capture groups (`const [, a, b, c] = match; const specifier = a ?? b ?? c;`) and add a negative unit check verifying all three import forms are caught.
Related: none

---

### RC2-023: Stale project, release, and milestone documentation across 12+ files
Severity: low   Confidence: confirmed
Category: IVI
Where: AGENTS.md:5,44; CONTRIBUTING.md:4,68; ROADMAP.md; CLAUDE.md:15-19; docs/architecture.md:6,16; docs/roadmap.md:25,31; docs/procedures/release.md:19; docs/v2-real-packages.md:30-60; README.md:86,863 at 7f6e6e8
Intent: D-43 (`js_interop` default, `watch()` API in `2.1.0`), `docs/process.md` (single source of truth), commit `117aa16` (no local scratch paths in docs), accurate release procedure.
Evidence: Static:
- `AGENTS.md:5,44`, `CONTRIBUTING.md:4,68`, `docs/architecture.md:6`: still describe `package:js` as the default (superseded by D-43).
- `docs/architecture.md:16`, `src/cli.ts:11`, `src/cliWatch.ts:3`, `test/api/cli-boundary.test.ts:11`: still cite `1.3.0` for the library `watch()` API (D-43 moved it to `2.1.0`).
- `ROADMAP.md`: omits `2.0.0`; `CLAUDE.md:15-19` omits I-04, I-10, I-11, STR, WIN, WFX, OVL, EXP, I-20; `docs/roadmap.md:25` still marks `API` as `In progress`.
- `docs/procedures/release.md:19`: still says "six files, about 450 kB unpacked, at 1.0.0" (actual `2.0.0` tarball is 14 files, 728 kB unpacked) and does not smoke-test importing `dart_bindgen` / `dart_bindgen/node`.
- `docs/v2-real-packages.md:30-60`: table still shows pre-EXP library counts (`konva` 34/33 vs 35/34, `@types/jquery` 4/4 vs 5/5, total `2,437 / 2,430`).
- Corpus `.d.ts` count drift: actual `def_files/` has `1,773` `.d.ts` files (`docs/process.md`: 1,773; `README.md:86,863` & `docs/README.md:33`: 1,729; `docs/roadmap.md:31`: 1,744; `test/stress.test.ts`: 1,746).
- Internal milestone briefs (`docs/milestones/{EXP,I-04,I-08,I-09,I-10,I-20,OVL,PJS,BND-2}.md`) still contain local scratch paths `<the pinned 26 packages>` and `/tmp/bnd2-work/repro/`.
Reproduction: `find def_files -name '*.d.ts' | wc -l` (prints `1773`) and line inspection of the cited files.
Falsification: Verified `d3-check-decisions` passes (`ok`) and `CHANGELOG.md` `[Unreleased]` correctly states `js_interop` as default; the drift is confined to the listed secondary docs and comments.
Consequence: Contradictory instructions for contributors, agents, and release operators running `docs/procedures/release.md`.
Remediation direction: Refresh the listed docs, update `docs/procedures/release.md` for the 14-file tarball and API smoke test, and standardize corpus counts before tagging `2.0.0`.
Related: `RC2-020`

---

### RC2-024: Dead exported functions left behind in `src/` (`reportGenerationFailures`, `runSemanticPass`)
Severity: low   Confidence: confirmed
Category: inventory
Where: src/reporting/run.ts:37 (reportGenerationFailures); src/engine/semantic/run.ts:27 (runSemanticPass) at 7f6e6e8
Intent: Clean, minimal shipped source tree (Pass 1 inventory & necessity).
Evidence: Static reachability grep across all of `src/`, `tools/`, and `test/`: `reportGenerationFailures` (`src/reporting/run.ts:37`, leftover from pre-API-1 CLI) and `runSemanticPass` (`src/engine/semantic/run.ts:27`, superseded by `runSemanticPassOnDraft`) each have exactly 1 occurrence in the repository (their own declarations) and 0 callers. (Nine additional internal symbols are exported unnecessarily despite having only same-file callers; listed in `02_INVENTORY.md` for owner decision.)
Reproduction: `grep -rnE '\b(reportGenerationFailures|runSemanticPass)\b' src/ tools/ test/`
Falsification: Verified neither symbol is re-exported by `src/api/index.ts` or `src/api/node.ts`, so removing them has zero public API impact.
Consequence: Minor dead code maintained in `src/`.
Remediation direction: Remove `reportGenerationFailures` and `runSemanticPass` (cleanup recommendation; confirm no external test fixture needs them).
Related: none
