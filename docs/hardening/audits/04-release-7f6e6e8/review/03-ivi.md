# Pass 2: Intent vs Implementation (IVI)

**Audited commit:** `7f6e6e8`.
**Intent baseline read in full:** `docs/decisions.md` + `docs/decisions-log.md` (D-01..D-61), `docs/hardening/decisions.md` + `docs/hardening/decisions-log.md` (HD-01..HD-29), `docs/hardening/findings.md`, `docs/issues.md`, `docs/architecture.md`, `docs/process.md`, `docs/roadmap.md`, `docs/v2-real-packages.md`, `docs/procedures/release.md`, `README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `ROADMAP.md`, `CLAUDE.md`, `AGENTS.md`, and milestone briefs `EXP.md`, `I-04.md`, `I-10.md`, `I-20.md`, `OVL.md`, `WFX.md`.

Mechanical decision-index consistency check (`d3-check-decisions`): **Verified correct** — exited 0 (`ok`, 61 entries in `docs/decisions-log.md`, 29 in `docs/hardening/decisions-log.md`).

---

## 1. Decision & Documentation Promise Matrix

| Decision / Doc | Core Promise | Code / Doc Reality at `7f6e6e8` | Label | Finding |
|---|---|---|---|---|
| **D-14** | Zero analyzer/compiler errors on generated Dart | Broken on OVL barrels, OVL owner-name clash, D-50 cross-key clash, PJS 3-level kind/bound overrides, nullable/default `widenToBound`, PJS class cycle | **Incorrect** (runtime) | `RC2-002`, `RC2-003`, `RC2-004`, `RC2-005`, `RC2-006`, `RC2-010`, `RC2-011`, `RC2-012`, `RC2-015` |
| **D-16** | Incremental watch rebuild equals cold build byte-for-byte | Diverges on (a) deleting a symlinked dependency dir (`node_modules/pkg`) while store target stays, and (b) editing a sibling `const` used by an `I-04` initializer in the same file | **Incorrect** (runtime) | `RC2-008`, `RC2-009` |
| **D-20** | No module-level mutable state across transpiler runs | `src/engine/emitter/packagejs/declarations.ts:103-112` keeps module-level `let activeProgram: object | undefined;` never cleared after a run | **Incorrect** (static) | `RC2-014` |
| **D-04** | No AI attribution anywhere | 0 hits across `v1.1.1..HEAD` commits, `src/`, `tools/`, `test/`, public docs | **Verified correct** (static) | — |
| **D-09 / D-10** | Nothing degraded silently; never degrade representable types | `planPublicNames` drops `BOUND_WIDENED` diagnostics (`RC2-016`); `I-04` degrades `bigint`, `null`, `undefined`, and strict `boolean \| undefined` (`RC2-017`) | **Incorrect** (runtime) | `RC2-016`, `RC2-017` |
| **D-40 / D-45** | Env-agnostic `dart_bindgen`, Node adapter `dart_bindgen/node`, strict path contracts | Core is browser-safe (`Verified correct`), but `writeFiles` and `linkPackage("@scope/..")` allow path traversal (`RC2-013`), cross-drive `GeneratedFile.path` leaks `D:/...` (`RC2-013`), empty `MemoryFileSystem` returns `directoryExists("/") === false`, UNC `join` drops `/` (`RC2-019`) | **Incomplete** (runtime) | `RC2-013`, `RC2-019` |
| **D-42 / D-43** | Generated Dart says `dart_bindgen`; default target is `js_interop` | Code matches (`Verified correct`); `AGENTS.md`, `CONTRIBUTING.md`, `docs/architecture.md` still say `package:js` is default, and `1.3.0` (moved to `2.1.0`) remains in `src/cli.ts:11`, `src/cliWatch.ts:3`, `docs/architecture.md:16` | **Incomplete** (static) | `RC2-023` |
| **D-44 / D-48 / D-49 / D-61** | `package:js` compiles cleanly with visible diagnostics | Fails `dart analyze` + `dart2js` on 3-level kind conflict (`RC2-012`), 3-level/differing/missing override bounds (`RC2-010`), nullable/default `widenToBound` (`RC2-011`), direct class `extends` cycle (`RC2-015`), and drops `BOUND_WIDENED` in barrels (`RC2-016`) | **Incomplete** (runtime) | `RC2-010`, `RC2-011`, `RC2-012`, `RC2-015`, `RC2-016` |
| **D-50 (I-08)** | `js_interop` restatement counted per Dart name, not per JS key | `visibleMembers` / `conflictingMembers` still groups by JS key first; misses cross-key Dart collisions (`on_click` vs `on_click`, `foo_1` vs `foo_1`) | **Incorrect** (runtime) | `RC2-006` |
| **D-51 (I-09)** | One canonical real-path identity per file; display preserves user spelling | Works for normal symlinked inputs; `canonicalOf` drops 1st char when parent ends in `/` (`c:/proj/missing.d.ts -> C:/roj/missing.d.ts`, `RC2-019`); watch symlink deletion breaks (`RC2-008`) | **Incomplete** (runtime) | `RC2-008`, `RC2-019` |
| **D-53 (I-04)** | Unannotated initialized declarations take checker's type | Works for simple literals/enums; degrades `bigint`, `null`, `undefined`, and `strictNullChecks` optional-property unions (`flag? = true`) to `Unrepresentable*` | **Incomplete** (runtime) | `RC2-017` |
| **D-57 (OVL)** | `js_interop` literal-keyed overloads (`<name>_<key>`), distinct key pos, safe fallback | Violates 3 promises: (1) barrels re-export stale `on_1, on_2` (`RC2-002`); (2) owner extension type name not reserved (`RC2-005`); (3) `keyLiterals` stops on repeated identical literal at pos 0 instead of finding distinct pos 1 (`RC2-018`) | **Incorrect** (runtime) | `RC2-002`, `RC2-005`, `RC2-018` |
| **D-58 (EXP-1 / I-16)** | `--root-is-default` binds `export default X` to `<root>` | On dual `export declare class X ... export default X`, binds `@JS("<root>.<X>")` instead of `@JS("<root>")` — compiles clean, crashes at runtime in Node and Chrome | **Incorrect** (runtime) | `RC2-001` |
| **D-59 (EXP-2/3/4)** | Explicit `export { X }` wins over `export *`; `export default X` / `export = X` barrel re-exports declaration | (1) `explicitExportOrigins` keys by TS name instead of Dart names, breaking `_helper`, overloads, keywords (`RC2-004`); (2) `planPublicNames` picks only 1st emitting facet for `export default` / `export =`, dropping overloads and dual-facet types (confirmed in `three/src/nodes/accessors/ModelNode.d.ts`, `RC2-003`) | **Incorrect** (runtime) | `RC2-003`, `RC2-004` |
| **D-60 (I-20)** | Class + interface of one name merged per TypeScript rules | `mergeNamedMembers` ignores `isStatic` and rejects explicit `public` modifier on class vs omitted on interface — splits valid TS declarations into `Box` + `Box_2` | **Incorrect** (runtime) | `RC2-007` |
| **I-13 (WFX-2)** | One native path spelling per path in Windows CLI output | `nativePathsInLine` splits on `" "`, turning `C:/Program Files/my app/a.d.ts` into mixed `C:\Program Files/my app/a.d.ts` and mangling `///` to `\\\` | **Incorrect** (static) | `RC2-019` |
| **`README.md`** | Accurate `2.0.0` user documentation | Three direct contradictions: line 519 (`package:js` "compiles for 9 of them"), lines 652–654 (`I-04` still listed as `package:js` limitation), line 496 (`_helper -> $helper` when code emits `JS$_helper`, using `$` only on overloaded `_fn`) | **Incorrect** (static + runtime) | `RC2-020` |
| **Project docs** | Consistent counts, status, release procedure | Stale default target in `AGENTS.md`/`CONTRIBUTING.md`/`docs/architecture.md`; corpus counts `1,729`/`1,744`/`1,746` vs actual `1,773`; stale `docs/v2-real-packages.md` table counts, `docs/roadmap.md`, `docs/procedures/release.md`, `CLAUDE.md`, `ROADMAP.md`; `/tmp/pjs-real` and `/tmp/bnd2-work` still in milestone briefs | **Incomplete** (static) | `RC2-023` |

---

## 2. Deferred / Accepted Register Check

Checked every open/deferred item in `docs/issues.md` (`I-21`, `RS-01`..`RS-34`) and `docs/hardening/findings.md` (`REL-010`, `REL-011`, `REL-013`, `CA-20`):
- **`REL-010`, `REL-011`, `REL-013`:** Not re-raised; no regression observed in those specific deferred conditions. (Note: `RC2-002`, `RC2-003`, `RC2-004` are distinct, newly introduced `2.0.0` OVL/EXP defects that trigger without leading-underscore collisions.)
- **`CA-20` deferral trigger fired:** `CA-20` deferred `minimatch` `GHSA-g3hv-75wg-m249` with *"revisit when ts-morph widens the range"*. `pnpm audit --json` now reports a second moderate advisory (`GHSA-c859-jr93-m5j4`) AND reports `@ts-morph/common@0.29.1` resolves both (`RC2-021`).
- **`I-21` / `RS-*`:** Not re-raised.

---

## 3. Design Critiques (Separate from Defects)

These are architectural/contract weaknesses where code matches or mostly matches current docs, recorded here for owner consideration rather than as compliance defects:

1. **OVL naming computed strictly inside `jsinterop` library emission (`D-57`).**
   Deriving literal-keyed overload names inside `src/engine/emitter/jsinterop/index.ts` / `overloads.ts` instead of on `ProgramIndex` (parameterized by target) means every cross-file planner (`planPublicNames`, `explicitExportOrigins`, semantic collision checks, `SemanticReport`) sees only the old `on_1`/`on_2` names. That architectural split directly causes `RC2-002` and makes cross-library consistency fragile. Moving target-aware overload naming to the program index (or a shared resolver queried by both emitters and `planPublicNames`) eliminates the split by construction.

2. **`GenerateReports` freezes internal pipeline implementation details under semver (`D-40`).**
   `dist/types-*.d.ts` exports `LinkReport`, `SemanticReport`, `ResolutionReport`, `ResolutionStrategy` (`"checker" | "exact" | "namespaceAlias" | "sameFile" | "uniqueGlobal"`), and `LinkStateName` (`"LinkedIndependent" | ...`) as semver-covered public types (`README.md:842`). Meanwhile `SemanticDiagnostic.message` still leaks internal stage jargon (`"is modeled but not emitted in Stage 4"`, `src/engine/semantic/run.ts:166`). Tightening or marking internal diagnostic/strategy fields as extensible before freezing `2.0.0` avoids accidental breaking changes when the linker or semantic pass evolves.

3. **`deriveOutputPath` places out-of-tree dependencies outside `basePath` rather than enforcing containment.**
   When an input imports a dependency outside `basePath` (e.g. a monorepo sibling or a Windows cross-drive `tsconfig` path), `GeneratedFile.path` produces `../...` or an absolute `D:/...` path. While `README.md` documents `GeneratedFile.path` as relative to `basePath`, the generator has no containment policy for external dependencies, pushing path-traversal risk onto callers and `writeFiles` (`RC2-013`).

4. **Watch mode duplicates pipeline setup outside `generate()` (`D-40`, `D-43`).**
   `WatchSession` (`src/watch.ts`) bypasses `FileSystem` and `generate()`, maintaining its own `ResolutionRun`, `canonicalOf` caching, and `fs.existsSync` checks — a structural source of D-16 drift (`RC2-008`). Deferred to `2.1.0` per D-43, but worth keeping tightly scoped until unified.

---

## 4. Coverage Table (Pass 2)

| Document Group | Files Read | How inspected | Status |
|---|---|---|---|
| Decisions & Hardening logs | `docs/decisions.md`, `docs/decisions-log.md` (D-01..D-61), `docs/hardening/decisions.md`, `docs/hardening/decisions-log.md` (HD-01..HD-29), `docs/hardening/findings.md` | Full read + `d3-check-decisions` | Verified |
| Public user docs | `README.md` (890 lines), `CHANGELOG.md` (654 lines), `CONTRIBUTING.md`, `ROADMAP.md` | Full read + cross-checked against CLI/API/runtime | Verified |
| Project truth docs | `CLAUDE.md`, `AGENTS.md`, `docs/{README,architecture,process,roadmap,issues,v2-real-packages}.md`, `docs/procedures/release.md` | Full read | Verified |
| Milestone briefs | `docs/milestones/{EXP,I-04,I-10,I-20,OVL,WFX}.md` (plus `grep` over all 22 briefs for local paths) | Full read of 6 key `2.0.0` briefs | Verified |
| Parity allow-list | `test/api/parity-allowlist.json` + spot diffs (`1.1.1` vs `7f6e6e8` on `three`, `leaflet`, `i20`) | Full read + runtime CLI diff | Verified (uncovered `RC2-003` in `three/ModelNode.dart`) |
