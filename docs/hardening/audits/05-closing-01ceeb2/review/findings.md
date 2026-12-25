# Audit Findings (`CL5`) — Closing Audit of `dart_bindgen` `2.0.0` Candidate (`01ceeb2`)

Every finding below is independently verified against commit `01ceeb2` (compared with `7f6e6e8` and `dart_bindgen@1.1.1`). Static and runtime evidence are kept separate. Minimal reproducers are stored under `repro/` in this audit folder. Each finding is classified as a **regression** (new in `7f6e6e8..01ceeb2`), an **incomplete fix** (a gap remaining in a row marked Fixed by HG-9/HG-10/HG-11), or **pre-existing** (older than this round).

---

### CL5-001: `js_interop` literal-keyed overload naming (`D-57`, `D-62`) silently hides an `export *` member on renamed re-exports (regression) and drops colliding same-file aliases
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/publicNames.ts:116-135,207-208 (plainNames, planPublicNames); src/engine/emitter/jsinterop/overloads.ts:336-352 (keyedTopLevelNames) at 01ceeb2
Intent: D-57 (`OVL`): "A key that is ... equal to another name of the type ... falls back to the numbered name"; D-62 (`HG-9`): renamed literal overloads take literal names without displacing real TypeScript exports; D-09 (never drop silently).
Evidence: **Classification: Regression (part 1, introduced by `HG-9`) + pre-existing (part 2, from `OVL`).**
- Static (part 1): `plainNames()` in `src/engine/emitter/packagejs/publicNames.ts:116-135` scans only `record.kind === "named"` records of `input.moduleExports`, ignoring names exported via `export * from ...`. When a barrel writes `export * from "./b"; export { on as listen } from "./a";` where `b.d.ts` exports `listen_click()` and `a.d.ts` exports `on(e: "click")` / `on(e: "hover")`, `plainNames().has("listen_click")` returns `false` and `planPublicNames` emits `external void listen_click(String e);` in `index.dart`. Because `index.dart` now declares `listen_click` in its own `publicNames`, `resolveExports` (`packagejs/index.ts:278`) hides `listen_click` from `export 'b.dart'`.
- Runtime (part 1): At `01ceeb2`, `index.dart` emits `export 'b.dart' hide listen_click;` and `external void listen_click(String e);` with **0 diagnostics**, silently dropping `b.dart`'s real TypeScript export `listen_click()`. At `7f6e6e8`, `index.dart` emitted `export 'b.dart';` with `listen_1` / `listen_2`, preserving `b.dart`'s `listen_click()`.
- Static & Runtime (part 2): In a single file (`a.d.ts`) declaring `on(e: "click")`, `on(e: "hover")`, `foo()`, and `export { foo as on_click }`, `keyedTopLevelNames` (`src/engine/emitter/jsinterop/overloads.ts:336-352`) builds `takenByFile` solely from `numbered.symbols`, ignoring same-file export aliases. `on(e: "click")` claims `on_click`, and `planPublicNames` then drops the real export `export { foo as on_click }` with `PUBLIC_NAME_UNAVAILABLE`.
Reproduction:
- Part 1: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-001-ovl-star-hide/index.d.ts -o /tmp/audit05-cl5-001` (inspect `/tmp/audit05-cl5-001/index.dart`: `export 'b.dart' hide listen_click;`, 0 diagnostics).
- Part 2: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-001b-same-file-alias/a.d.ts -o /tmp/audit05-cl5-001b` (observe `PUBLIC_NAME_UNAVAILABLE` dropping `foo as on_click`).
Falsification: Verified that when `listen_click` is re-exported via an explicit named list (`export { listen_click } from "./b"; export { on as listen } from "./a";`, tested in `test/decl/names-exports-merge.test.ts:52`), `plainNames()` catches it and falls back to `listen_1`. Replacing the named list with `export * from "./b";` immediately triggers the silent hide; verified at `7f6e6e8` from `/tmp/audit05-old` that `b.dart`'s `listen_click` was preserved prior to `HG-9`. Checked 7 major real packages (`three`, `chart.js`, `pixi.js`, `konva`, `hls.js`, `phaser`, `matter-js`): 0 occurrences.
Consequence: Any `js_interop` barrel combining `export *` with a renamed literal-keyed overload silently drops a real exported function/type whose name matches `<alias>_<literal>`, with zero diagnostics; a same-file renamed export matching `<fn>_<literal>` is dropped with `PUBLIC_NAME_UNAVAILABLE`. Because `2.0.0` freezes `js_interop` overload names, fixing this later would rename public bindings.
Remediation direction: Include names supplied by `export *` target files (from `index.symbols` / export graph) in `plainNames()` (or settle renamed literal keys after star exports are known), and include same-file export-list alias names in `keyedTopLevelNames`'s `takenByFile`, so colliding literal keys fall back to their numbered names instead of displacing real exports.
Related: `RC2-002` (incomplete fix / regression), `CL5-002`

---

### CL5-002: Barrel re-export of a collision-renamed overload drops the colliding export and binds its name to the wrong JS symbol
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/publicNames.ts:202-227 (planPublicNames) at 01ceeb2
Intent: D-62 (`HG-9`, `RC2-002`): "Every `show` and `hide` list is written from the public names the declaring library really wrote for a declaration"; D-09; D-14.
Evidence: **Classification: Incomplete fix of `RC2-002` (and worse for the colliding symbol than `7f6e6e8`).**
- Static: In `src/engine/emitter/packagejs/publicNames.ts:202`, `planPublicNames` decides whether an export-list element keeps the declaration's own Dart name via `if (own === numbered || own === keyed || (index.isUnhidden(facet) && element.name === facet.ir.name))`. When the declaring file `a.d.ts` has both `export declare const fn_1: number;` and overloaded `export declare function fn(x: number): void; export declare function fn(x: string): void;`, semantic name allocation collision-renames the first overload in `a.dart` to `own = "fn_1_2"` while `publicNamesOf(..., "fn")` returns `numbered = "fn_1"`. Because `"fn_1_2" !== "fn_1"` and `isUnhidden` is `false`, `planPublicNames` misclassifies `export { fn } from "./a"` as a renamed export and emits a second top-level declaration `@JS("fn") external void fn_1(num x);` directly in `index.dart`. Then `resolveExports` sees `fn_1` declared in `index.dart`'s own `publicNames` and hides `a.dart`'s `fn_1` from `export 'a.dart' show fn_1, fn_2;`.
- Runtime: In both `js_interop` and `package:js`, `index.dart` emits `export 'a.dart' show fn_2;` and `@JS("fn") external void fn_1(num x);`. The exported constant `const fn_1: number` disappears completely from `index.dart`, and any Dart consumer importing `index.dart` and reading `num x = fn_1;` fails `dart analyze` with `invalid_assignment` (`A value of type 'void Function(num)' can't be assigned to a variable of type 'num'`). (At `7f6e6e8`, `index.dart` at least exported `fn_1` from `a.dart` and mis-emitted `fn_2`, so `fn_1` itself wasn't clobbered.)
Reproduction: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-002-barrel-ovl-coll/index.d.ts -o /tmp/audit05-cl5-002` (inspect `/tmp/audit05-cl5-002/a.dart` vs `/tmp/audit05-cl5-002/index.dart`: `fn_1` constant is missing and replaced by `@JS("fn") external void fn_1(num x);`).
Falsification: Verified that without `export declare const fn_1: number;` in `a.d.ts`, `own` is `"fn_1"` so `index.dart` properly emits `export 'a.dart' show fn_1, fn_2;`. Verified the failure reproduces identically in both `js_interop` and `package:js`.
Consequence: Any barrel re-exporting an overloaded function whose declaring file had a collision-renamed overload (`fn_1_2`) silently breaks `D-62`'s name agreement, drops a simultaneously re-exported `fn_1` symbol with zero diagnostics, and binds `fn_1` to the wrong JavaScript target.
Remediation direction: Check whether the export-list element is an unrenamed re-export of the declaration (`element.name === facet.ir.name` or the declaration's `aliasOnlyName`) rather than comparing `own === numbered` against a pre-collision spelling; when unrenamed, always re-export `own` (`fn_1_2`) via `exportFrom(declaredIn, [own])` and push it to `explicit`.
Related: `RC2-002` (incomplete fix), `CL5-001`, `CL5-008`

---

### CL5-003: `js_interop` cross-key `Object`-member restatement (`toString()` vs `JS$toString`) mangles the restatement to `JS$toString_()` and fails Dart compilation
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/jsinterop/declarations.ts:366-373 (memberName) at 01ceeb2
Intent: D-50 (`RC2-006`): "an extension type restates every Dart member name that two or more of its supertypes provide from different declarations ... counted per Dart name, not per JavaScript key"; D-14 (zero analyzer/compiler errors).
Evidence: **Classification: Incomplete fix of `RC2-006`.**
- Static: In `src/engine/emitter/jsinterop/declarations.ts`, `conflictingMembers` (lines 933-956) correctly detects that `A.toString()` (`emittedName` -> `"JS$toString"`) and `B.JS$toString` (`emittedName` -> `"JS$toString"`) collide on Dart name `JS$toString`, and passes `A.toString()` to `emitRedeclared` -> `emitMethod` -> `memberName(method, owner, false)`. Because `A.toString()` is a valid `Object.toString` override in `package:js` (HD-28), semantic naming kept `dartName = "toString"`, which is in `OBJECT_MEMBERS`. `memberName` (`declarations.ts:366-373`) computes `let name = "JS$toString"` and loops `while (owner.used.has(name) || owner.used.has("static:" + name) || owner.instanceNames.has(name)) name = name + "_"`. Because `B` declares a literal member `JS$toString`, `owner.instanceNames` of `C extends A, B` contains `"JS$toString"`, causing `memberName` to rename the restated member to `JS$toString_`.
- Runtime: On `cl5-003-tostring-js/a.d.ts`, `C` emits `@JS("toString") external String JS$toString_();` instead of `JS$toString()`. `dart analyze` fails with `conflicting_inherited_method_and_setter` AND `extension_type_inherited_member_conflict` (on `C` and on any subtype `D extends C`); `dart compile js` fails compilation (`Error: Can't inherit members that conflict with each other` / `The extension type 'C' can't inherit the member 'JS$toString' from more than one extension type`). Also fails when `B` has `JS$toString(): number;` (method vs method, `extension_type_inherited_member_conflict`).
Reproduction: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-003-tostring-js/a.d.ts -o /tmp/audit05-cl5-003` (inspect `/tmp/audit05-cl5-003/a.dart`: `C` emits `JS$toString_()`, then run `dart analyze` / `dart compile js`).
Falsification: Verified that when `A` has `toString: string` (a property, which semantic naming already renamed to `JS$toString` so `OBJECT_MEMBERS.has(raw)` is `false`), `C` emits `JS$toString` and analyzes cleanly; verified that same-key `A.toString()` + `B.toString()` does not put `"JS$toString"` in `owner.instanceNames` (which uses `resolveMemberName`, returning `"toString"`), so it also analyzes cleanly. Only cross-key `toString()` (method) vs `JS$toString` (method or property) triggers the collision in `memberName`.
Consequence: Extension types inheriting a valid-override `toString()` method from one supertype and a `JS$toString` member from another fail `dart analyze`, `dart2js`, and `dart2wasm`.
Remediation direction: In `emitRedeclared`, emit restated members under the exact conflicting Dart name computed by `emittedName` without running `memberName`'s `owner.instanceNames` avoidance loop (the entire purpose of restatement is to redeclare that exact inherited name so it hides both supertypes).
Related: `RC2-006` (incomplete fix)

---

### CL5-004: `mergeClassInterface` / `typeIdentity` silently merges invalid `ReadonlyArray<T>` vs `T[]` (regression) and falsely splits valid optional-alias / `"null"`-literal merges
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/engine/semantic/identity.ts:64-70 (typeIdentity); src/engine/semantic/merge.ts:678-683 (mergeNamedMembers) at 01ceeb2
Intent: D-60 (`I-20`, `RC2-007`): "An interface and a class of one name are one Dart type, merged by TypeScript's declaration-merging rule (TS2428) ... A merge TypeScript refuses ... stays refused, both halves kept, with `DECLARATION_MERGE_CONFLICT`."
Evidence: **Classification: Regression (part 1, introduced by `HG-9`) + Incomplete fix of `RC2-007` (part 2).**
- Static & Runtime (part 1 — regression): `src/engine/semantic/identity.ts:64-70` collapses BOTH `Array<T>` and `ReadonlyArray<T>` to `{ kind: TypeKind.Array, name: "array", isNullable: type.isNullable, elementType: args[0] }`. Verified with `tsc --noEmit --strict` (TypeScript 6.0.2) that `export declare class RoArrClash { xs: number[]; } export interface RoArrClash { xs: ReadonlyArray<number>; }` is REJECTED by TypeScript (`TS2717: Subsequent property declarations must have the same type. Property 'xs' must be of type 'number[]', but here has type 'readonly number[]'`). At `7f6e6e8`, `dart_bindgen` properly refused the merge with `DECLARATION_MERGE_CONFLICT` + `UNSUPPORTED_DECLARATION_GROUP`. At `01ceeb2`, `dart_bindgen` silently merges them with 0 diagnostics into one writable `RoArrClash` class.
- Static & Runtime (part 2 — incomplete fix): `src/engine/semantic/merge.ts:680` writes:
  ```ts
  if (isOptional && type.isNullable && !/\bnull\b/.test(type.originalText ?? "null")) {
    type = { ...type, isNullable: false };
  }
  ```
  Two bugs occur here, both verified accepted by `tsc --noEmit --strict` with 0 errors and both falsely split into `Name` / `Name_2` with `DECLARATION_MERGE_CONFLICT` by `01ceeb2`:
  1. `export type MaybeNum = number | undefined; export declare class OptAlias { x?: number | undefined; } export interface OptAlias { x?: MaybeNum; }`: on `number | undefined`, `type.isNullable` is `true` and stripped before `identity(type)` runs, whereas on `MaybeNum`, `type.isNullable` is `false` (a `TypeReference`), so line 680 does not strip it and `identity(MaybeNum)` expands it to `number` with `isNullable: true`, causing a false mismatch.
  2. `export declare class NullLitStr { x?: "null" | undefined; } export interface NullLitStr { x?: "null"; }`: `/\bnull\b/` matches inside the quoted string literal `"null"`, preventing `isNullable` from being stripped on `"null" | undefined`, causing a false mismatch against `"null"`.
Reproduction:
- Regression: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-004-merge-identity/invalid.d.ts -o /tmp/audit05-cl5-004-inv` (0 diagnostics, merged into one `RoArrClash`; compare with `tsc --noEmit --strict`).
- Incomplete fix: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-004-merge-identity/valid.d.ts -o /tmp/audit05-cl5-004-val` (4 semantic diagnostics, split into `OptAlias`/`OptAlias_2` and `NullLitStr`/`NullLitStr_2`; `tsc --noEmit --strict` accepts both with 0 errors).
Falsification: Verified individually with `tsc --noEmit --strict` that `ReadonlyArray<number>` vs `readonly number[]` IS valid (and merges), while `ReadonlyArray<number>` vs `number[]` IS invalid (`TS2717`), and both `OptAlias` and `NullLitStr` ARE valid (0 `tsc` errors). Also verified `abstract class { abstract x: number }` + `interface { x: number }` IS rejected by `tsc` (`TS2687`), confirming `merge.ts`'s `isAbstract` check is correct.
Consequence: Valid TypeScript class+interface merges using optional properties typed with `T | undefined` aliases (a common pattern) or `"null"` string literals still fail to merge and split into broken `Name` / `Name_2` types; invalid `Array` vs `ReadonlyArray` merges are silently accepted instead of diagnosed.
Remediation direction: (1) Preserve mutability in `identity.ts` (e.g., distinguish `readonly` arrays from mutable arrays — parser `TypeOperator` `readonly T[]` and `host.qualifiedName === "ReadonlyArray"` normalize to one readonly-array key, separate from `Array<T>` / `T[]`); (2) track `undefined` vs `null` structurally in `identity.ts` (or inspect normalized IR union members rather than regex-testing `originalText` before alias expansion) so optionality strips `undefined` (not `null` and not `"null"`) after alias expansion.
Related: `RC2-007` (incomplete fix / regression)

---

### CL5-005: `WatchSession.readsThrough` and `cliWatch` do not canonicalize paths under a symlinked workspace root, silently missing non-`node_modules` symlink and directory removals in `-w` mode
Severity: medium   Confidence: confirmed
Category: implementation
Where: src/watch.ts:575-579 (WatchSession.readsThrough); src/cliWatch.ts:70-79,102-107 (runWatch) at 01ceeb2
Intent: D-16 (watch output equals cold build byte for byte), D-51 (symlinked workspace/temp roots behave identically to real paths), D-64, `RC2-008`, `VFY-004`.
Evidence: **Classification: Incomplete fix of `RC2-008` and `VFY-004` (new code introduced in `HG-11`).**
- Static:
  1. `WatchSession.readsThrough(path)` (`src/watch.ts:575-579`) computes `const target = toCorePath(resolve(path));` without calling `this.run.canonicalOf(...)`, then compares `target` against `this.links.keys()` and `this.liveFiles`. Because `ResolutionRun` canonicalizes inputs and resolved files to real paths (D-51), `this.liveFiles` and `this.links` hold real paths (e.g., `/private/tmp/...` on macOS, or the real target of any symlinked project root on Linux/macOS). When `cliWatch.ts` calls `watch(root, { recursive: true }, changedUnder(root))` where `root` is the user-spelled symlinked path (`/tmp/.../proj`), `changedPath` is `/tmp/.../proj/vendor/pkg` (or `/tmp/.../proj/sub`). `readsThrough("/tmp/.../proj/vendor/pkg")` returns `false` while `readsThrough("/private/tmp/.../proj/vendor/pkg")` returns `true`.
  2. In `src/cliWatch.ts:102-107`, `linked` stores `path.resolve(link)` from `session.linkPaths()`, which are also real paths (`/private/tmp/...`), never matching non-real `changedPath` (`/tmp/...`).
  3. Furthermore, for relative imports through a symlinked directory (`import "./vendor/pkg"`), TypeScript's module resolver does not call `realpath` on `vendor/pkg/index.d.ts`, so `this.links` does not record `vendor/pkg` and `session.linkPaths()` returns only `['/tmp']` (not `vendor/pkg`), meaning Linux Node 22's per-link-directory watcher (`VFY-004`) would not watch `vendor/` either.
- Runtime:
  1. `repro-watch-and-paths.mts cl5-005` prints `readsThrough(/tmp spelling): false` vs `readsThrough(real spelling): true`.
  2. Live CLI watch test (`pnpm dev -d /tmp/audit05-verify/cli-w-sym/proj/main.d.ts -o .../out -w` vs `/private/tmp/...`): unlinking `proj/vendor/pkg` under `/tmp/...` produced **no rebuild** (`rebuilt: false`), whereas the exact same setup under `/private/tmp/...` rebuilt in 11.5 ms (`rebuilt: true`).
Reproduction: `pnpm exec tsx audit/05-closing-01ceeb2/repro/repro-watch-and-paths.mts cl5-005` (shows `readsThrough` returning `false` on `/tmp` spelling and `true` on real spelling).
Falsification: Verified that `proj/node_modules/pkg` under `/tmp/...` DOES rebuild in `cliWatch.ts` only because `cliWatch.ts:75` has a separate hardcoded regex `!/(^|[\\/])node_modules([\\/]|$)/.test(fileName.toString())` that bypasses `linked.has` and `readsThrough`. Any non-`node_modules` symlinked directory (`vendor/pkg`, monorepo workspace link) or regular subdirectory removal (`rm -rf sub/`) under a symlinked workspace root fails to trigger a rebuild.
Consequence: In `dart_bindgen -w` under macOS `/tmp` or any symlinked project/workspace directory, removing a non-`node_modules` symlinked dependency directory or deleting a subdirectory of imported `.d.ts` files silently leaves stale generated output on disk until watch is restarted.
Remediation direction: Canonicalize `path` in `WatchSession.readsThrough` via `this.run.canonicalOf(resolve(path))` (checking both user spelling and canonical spelling against `this.links` and `this.liveFiles`), normalize/store both `root` and `realRoot` spellings in `cliWatch.ts`'s `linked` set (or watch `realRoot` when canonicalizing), and scan `this.liveFiles` ancestors (not only `this.links`) in `linkPaths()` so relative-import symlinks are watched on Linux Node 22 too.
Related: `RC2-008` (incomplete fix), `VFY-004` (incomplete fix)

---

### CL5-006: `package:js` 3-level `MEMBER_KIND_CONFLICT` wrongly drops compatible `implements I` (`HERITAGE_KIND_CONFLICT`), and renamed getter/setter pairs emit duplicate diagnostics
Severity: low   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/declarations.ts:2020-2029,2175-2185 (decideHeritage, renameMembers) at 01ceeb2
Intent: D-48 rule 1, D-49 point 5, D-63 (`RC2-012`): "What a class inherits is read from the class bodies written above it, so a member renamed into an extension (D-49 point 5) hides nothing below."
Evidence: **Classification: Incomplete fix of `RC2-012`.**
- Static: In `src/engine/emitter/packagejs/declarations.ts:2020-2029` (`decideHeritage` → `absorb`), `inheritedKinds` is populated via `inheritedKindsOf(type, env, inheritedKinds)` (which checks `inClassBody`, properly ignoring renamed extension members), whereas `kinds` is still populated via `memberKinds(ir, env)` (which calls `ownKinds`, including members renamed out of `Mid`'s class body into `MidExtension`!). When `Base` declares `foo(): void`, `Mid extends Base` declares `foo: number` (renamed to `JS$foo` in `MidExtension`), and `Sub extends Mid implements I` where `I` declares `foo(): void`, `Mid`'s Dart class body only has `foo()` (a method) — completely compatible with `I.foo()`. Because `kinds.get("foo")` contains both `"method"` and `"accessor"`, `refusal(I)` rejects `I` with `HERITAGE_KIND_CONFLICT`.
- Static (part 2): In `renameMembers` (`declarations.ts:2183`), `moving` contains separate entries for `get foo` and `set foo`; both push `{ name: "foo", renamed: "JS$foo" }` to `kept.renamedMembers`, producing duplicate comments (`foo is JS$foo, foo is JS$foo`) and two identical `MEMBER_KIND_CONFLICT` diagnostics.
- Runtime: On `cl5-006-pjs-3level-impl/a.d.ts` (`--target package:js`), `Sub` emits `class Sub extends Mid` with `// Heritage left out, a member is a method in one and a property in the other: implements I` (`HERITAGE_KIND_CONFLICT`), and `SubAcc` emits `// Members renamed, ...: foo is JS$foo, foo is JS$foo` with two `MEMBER_KIND_CONFLICT` diagnostics.
Reproduction: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-006-pjs-3level-impl/a.d.ts -o /tmp/audit05-cl5-006 --target package:js -lv`
Falsification: Verified that `class Sub extends Mid implements I` compiles cleanly under `dart analyze` and `dart2js` because `Mid.foo` lives in `MidExtension` as `JS$foo` and does not conflict with `I.foo()`. Verified `Sub` still compiles without `implements I`, so impact is a lost subtype edge and duplicate diagnostic rather than a compile break.
Consequence: On a 3-level kind-flip chain, a subclass loses assignability to an interface whose member kind matches its actual Dart superclass body, and renamed getter+setter pairs emit duplicate comments/diagnostics.
Remediation direction: Populate `kinds` in `absorb()` using `inheritedKindsOf` (class-body members only) rather than `memberKinds`, and record each renamed member name in `kept.renamedMembers` only once when allocating `free` in `renameMembers`.
Related: `RC2-012` (incomplete fix)

---

### CL5-007: `export default NS` of a pure namespace emits an empty barrel library
Severity: low   Confidence: confirmed
Category: implementation
Where: src/engine/emitter/packagejs/publicNames.ts:154-169 (planPublicNames) at 01ceeb2
Intent: D-59 (`EXP-3` / `I-18`), D-62 (`RC2-003`): a barrel whose export is `export default X` re-exports the target's declarations under their Dart names.
Evidence: **Classification: Incomplete fix of `RC2-003` (also present at `7f6e6e8`).**
- Static: For `a.d.ts`: `export declare namespace NS { export function foo(): number; }` and `index.d.ts`: `import { NS } from "./a"; export default NS;`, `reexportsRendered` (`src/engine/phase/emitterPhase.ts:86`) sees `record.targets` contains `a.d.ts::NS|foo` and marks `index.d.ts` as emitting. Then `planPublicNames` (`src/engine/emitter/packagejs/publicNames.ts:154-169`) filters `record.targets` with `const isHead = path ? path.length === 1 : !fqn.slice(...).includes("|"); if (!isHead) continue;`. For a pure namespace (with no class/var/function head), every target has `path.length >= 2`, so every target is skipped and zero `export` directives are generated.
- Runtime: In both `js_interop` and `package:js`, `index.dart` is written containing only the file header and `library index;` — zero `export` directives and zero diagnostics — whereas `export { NS } from "./a";` emits `export 'a.dart' show foo;`.
Reproduction: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-007-pure-ns-default/index.d.ts -o /tmp/audit05-cl5-007` (inspect `/tmp/audit05-cl5-007/index.dart`: empty library with no `export` directive).
Falsification: Verified that when `NS` is merged with a class/const head (`export declare class NS {} export declare namespace NS { ... }`), `isHead` is `true` for the head class/const (intentionally omitting merged namespace members per `publicNames.ts:160` comment). The defect is specific to a pure namespace with no head symbol.
Consequence: A barrel whose entry is `import { NS } from "./a"; export default NS;` for a pure namespace writes a useless empty `.dart` file that exposes none of the namespace's members and emits no warning.
Remediation direction: In `planPublicNames`'s `assignment` branch, if none of `record.targets` is a head symbol (`!hasHead`), re-export the namespace's member facets (`exportFrom(sourceFileOfFQN(fqn), facets.map(...))`), matching `export { NS } from "./a"`.
Related: `RC2-003` (incomplete fix)

---

### CL5-008: `js_interop` alias-only leading-`_` overloaded export (`export { impl as _pub }`) uses `JS$_pub_1` instead of `$pub_1` and fails explicit `export *` resolution
Severity: low   Confidence: confirmed
Category: implementation
Where: src/engine/semantic/names.ts; src/engine/emitter/jsinterop/index.ts:80-89; src/engine/emitter/packagejs/index.ts:250-264 at 01ceeb2
Intent: HD-30 (`js_interop` overloads of an exported `_fn` are `$fn_1`, `$fn_2`); D-59 / D-62 (`RC2-004`: an explicit `export { _pub } from "./a"` overrides `export * from "./b"`).
Evidence: **Classification: Incomplete fix of `RC2-004` / `HD-30` inconsistency in `js_interop`.**
- Static: When `a.d.ts` writes `declare function implA(x: number): void; declare function implA(x: string): void; export { implA as _pub };`, `aliasOnlyNames` passes `"_pub"` into `assignSemanticNames`, which runs `legalDartName("_pub", "value")` → `"JS$_pub"`, producing `JS$_pub_1` and `JS$_pub_2`. Because those names no longer start with `_`, `js_interop`'s `unhideTopLevelNames` never converts them to `$pub_1` / `$pub_2` (unlike direct `export declare function _pub`, which stays `_pub_1` through semantic naming and becomes `$pub_1` in `js_interop`). Consequently, in `index.d.ts` (`export * from "./a"; export * from "./b"; export { _pub } from "./a";`), `a.dart` emits `JS$_pub_1`, `JS$_pub_2` while `b.dart` emits `$pub_1`, `$pub_2`. `resolveExports` (`packagejs/index.ts:250-264`) sees no shared Dart name between `a.dart` and `b.dart` and leaves `b.dart`'s `$pub_1`, `$pub_2` unhidden.
- Runtime: In `js_interop`, `index.dart` emits `export 'a.dart';` and `export 'b.dart';` (exposing `b.dart`'s `$pub_1`/`$pub_2` despite the explicit `export { _pub } from "./a"`). In `package:js`, both files emit `JS$_pub_1`/`JS$_pub_2`, so `index.dart` properly emits `export 'b.dart' hide JS$_pub_1, JS$_pub_2;`.
Reproduction: `pnpm dev -d audit/05-closing-01ceeb2/repro/cl5-008-alias-underscore/index.d.ts -o /tmp/audit05-cl5-008` (inspect `/tmp/audit05-cl5-008/index.dart`: both `export 'a.dart';` and `export 'b.dart';` with no `hide`).
Falsification: Verified that `package:js` output handles this case cleanly (`export 'b.dart' hide JS$_pub_1, JS$_pub_2;`) because both spellings match `JS$_pub_1`; only `js_interop` splits `_pub` overloads between `$pub_1` (direct) and `JS$_pub_1` (alias-only).
Consequence: In `js_interop`, an alias-only leading-underscore overload takes a different public spelling than a directly declared one, and an explicit barrel re-export fails to hide a conflicting `export *` overload of the same TypeScript name.
Remediation direction: Either keep alias-only overloaded `_name` stems as `_name_1` in semantic naming so `unhideTopLevelNames` applies `HD-30` uniformly (`$pub_1` in `js_interop`, `JS$_pub_1` in `package:js`), or make `resolveExports` displace conflicting `export *` symbols by TypeScript export name as well as Dart name.
Related: `RC2-004` (incomplete fix), `REL-013` (deferred)

---

### CL5-009: Windows CLI `nativePathsInLine` corrupts triple-slash directives (`/>` → `\>`), misses quoted paths, and splits non-file paths containing spaces
Severity: low   Confidence: confirmed
Category: implementation
Where: src/reporting/path.ts:29-38 (nativePathsInLine); test/api/paths.test.ts:146 at 01ceeb2
Intent: WFX-2 / I-13 / `RC2-019` part 4: Windows CLI log lines display rooted paths natively (including paths with spaces) without corrupting non-path text such as triple-slash directives.
Evidence: **Classification: Incomplete fix of `RC2-019` part 4 (with blind regression test).**
- Static: `src/reporting/path.ts:33-37` defines `const root = String.raw`(?:[A-Za-z]:\/|\/\/?(?=[^\/\s]))`;` and `const file = String.raw`.*?\.(?:[cm]?ts|dart|json)(?=$|[:,)\s])`;`, matched after `(^|[\s(])`.
  1. `\/(?=[^\/\s])` matches `/>` in a real TypeScript triple-slash directive (`/// <reference types="./a" />`) because `>` is neither `/` nor whitespace, corrupting `/>` into `\>`. (`test/api/paths.test.ts:146` missed this because its test string wrote `<reference path="./a">` without the closing `/>`.)
  2. The prefix `(^|[\s(])` excludes `"` and `'`, so quoted paths (`"C:/Program Files/my app/a.d.ts"`) are not converted at all.
  3. A rooted directory path with spaces and no file extension (`Processing 1 files to C:/Program Files/my out`) falls through to `\S*`, converting only the first word (`C:\Program Files/my out`).
- Runtime: `repro-watch-and-paths.mts cl5-009` outputs:
  - `/// <reference types="./a" /> in C:/Program Files/my app/a.d.ts` → `/// <reference types="./a" \> in C:\Program Files\my app\a.d.ts`
  - `Error in "C:/Program Files/my app/a.d.ts"` → unchanged
  - `Processing 1 files to C:/Program Files/my out` → `Processing 1 files to C:\Program Files/my out`
Reproduction: `pnpm exec tsx audit/05-closing-01ceeb2/repro/repro-watch-and-paths.mts cl5-009`
Falsification: Verified that on macOS/Linux (`platform !== "win32"`), `nativePathsInLine` returns `line` unchanged, and that `"Processing 1 files to ..."` in `src/cli.ts` uses `displayPath` directly rather than `nativePathsInLine`. However, any `-l` log line from `format.ts` / `linker.ts` containing a quoted path, triple-slash `/>`, or extensionless directory path with spaces passes through `logToConsole` → `nativePathsInLine`.
Consequence: Minor Windows `-l` CLI display corruption on lines mentioning `/>` or quoted/extensionless paths with spaces; generated Dart and library API outputs are unaffected.
Remediation direction: Restrict POSIX-style leading `/` matching to path characters (`(?=[A-Za-z0-9._~-])` instead of `(?=[^/\s])`), allow quote boundaries (`["']`) before `root`, and fix `test/api/paths.test.ts:146` to test real `/// <reference path="./a" />` syntax.
Related: `RC2-019` (incomplete fix)

---

### CL5-010: Residual documentation inaccuracies after `RC2-023` and `HG-9`/`HG-11` (`docs/v2-real-packages.md`, `docs/hardening/findings.md`, `docs/architecture.md`, `docs/decisions.md`, `ROADMAP.md`, `CLAUDE.md`)
Severity: low   Confidence: confirmed
Category: IVI
Where: docs/v2-real-packages.md:183; docs/hardening/findings.md:137; docs/architecture.md:44; docs/decisions.md:53; ROADMAP.md:50; CLAUDE.md:21; docs/hardening/README.md:94 at 01ceeb2
Intent: Accurate `2.0.0` project documentation, single source of truth (`docs/process.md`, `RC2-023`, `HD-30`).
Evidence: **Classification: Incomplete fix of `RC2-023` + merge-time doc drift from `HG-9`/`HG-11`.**
- Runtime + Static (`docs/v2-real-packages.md:183`): still states `package:js` output on the 26 real packages has `4 UNUSED_ELEMENT, 1 UNUSED_ELEMENT_PARAMETER (chart.js's underscore-named overloads)`. Running `dart analyze --format=machine` on generated `chart.js` (`package:js`) at `01ceeb2` yields **0 `UNUSED_ELEMENT` and 0 `UNUSED_ELEMENT_PARAMETER`** (15 `DEPRECATED_MEMBER_USE` infos only), because `VFY-003` (`HG-9`) renamed those four overloads (`_lookup_1`/`_lookup_2`, `_readValueToProps_1`/`_readValueToProps_2`) to `JS$_*`.
- Static (`docs/hardening/findings.md:137`): `Counts:` line states `114 rows ... Open: 0 · Fixed: 77 (65 prior through PLN-014; audit-03 fix round: ...) · Deferred: 3 ... · Duplicate: 8`. `77 + 3 + 8 = 88 ≠ 114`: the 26 audit-04 fixed rows were omitted from the `Fixed:` count (actual `Fixed:` count is `103`).
- Static (`docs/architecture.md:44` and `docs/decisions.md:53`): both still state `$name` for leading-`_` exports without reflecting `HD-30` (`JS$_name` for non-overloaded exports, `$name_1` only for overloads; `docs/decisions-log.md:266` marks `D-34` `Refined by D-35, HD-30`, but the active index row in `docs/decisions.md:53` still omits `HD-30`).
- Static (`ROADMAP.md:50`): link `[README](README.md#verified-not-claimed)` points to a non-existent heading (actual heading at `README.md:81` is `## Measured results`, `#measured-results`).
- Static (`CLAUDE.md:21` & `docs/hardening/README.md:94`): `CLAUDE.md:21` still says `release audit 04 is being fixed (HG-9–HG-11)`, and `docs/hardening/README.md:94` lists only `HD-30` in `HG-9`'s Decisions column, omitting `D-62`.
Reproduction: Inspect the cited lines; run `pnpm dev -d <real-packages>/chart.js/dist/types.d.ts -o /tmp/audit05-chartjs-pjs --target package:js --js-root Chart` and `dart analyze` the output (0 `UNUSED_ELEMENT`, 0 `UNUSED_ELEMENT_PARAMETER`).
Falsification: Verified `README.md` (all three `RC2-020` items and "Upgrading to 2.0.0"), `CHANGELOG.md` (apart from the pending release date noted in `00_REQUEST.md`), `AGENTS.md`, `CONTRIBUTING.md`, `docs/procedures/release.md`, and `d3-check-decisions` are accurate at `01ceeb2`.
Consequence: Minor inconsistencies in internal/secondary documentation and register totals; no user-facing `README.md` or code defect.
Remediation direction: Update the seven listed lines alongside the `CHANGELOG.md` `2.0.0` release date update before tagging `2.0.0`.
Related: `RC2-023` (incomplete fix), `VFY-003`
