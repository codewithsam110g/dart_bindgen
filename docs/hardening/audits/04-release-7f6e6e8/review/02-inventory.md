# Pass 1: Inventory and Necessity

**Audited commit:** `7f6e6e8` (delta `v1.1.1..7f6e6e8`, 66 commits, 227 files changed, +14,577/-1,754 lines).
**Method:** Independent outside audit per `<skills>/audit/SKILL.md`. Static inspection of every top-level component, build/CI config, dependency, tool script, and export reachability across `src/`, `tools/`, and `test/`.

---

## 1. Top-level Component Inventory

| Component | Path(s) | Purpose | Consumers | Necessity & Verdict |
|---|---|---|---|---|
| Public library core (env-agnostic) | `src/api/{index,types,generate,memory,paths,reports,format,stdlib,tsHost}.ts` | ESM browser/Node library API (`generate`, `formatReport`, `createMemoryFileSystem`, `linkPackage`, `getStandardLibrary`, types) (D-40) | Published `dist/index.js`, CLI one-shot (`src/cli.ts`), external callers | **Verified correct** — needed; zero Node imports confirmed statically and by browser bundle inspection. |
| Node adapter | `src/api/node.ts`, `src/api/inputs.ts` | Disk `FileSystem`, `collectInputs`, `writeFiles`, core/native path conversion | Published `dist/node.js`, `src/cli.ts`, `src/cliWatch.ts` | **Verified correct** — needed; cleanly separates Node APIs from core. |
| CLI & Watch boundary | `src/cli.ts`, `src/cliOptions.ts`, `src/cliWatch.ts`, `src/watch.ts` | CLI parsing (`yargs`), one-shot over `generate()`, incremental watch over `WatchSession` | Published `dist/cli.js` (`bin: dart_bindgen`) | **Verified correct** — needed; watch remains on `Transpiler`/`fs` until 2.1.0 (D-43), dynamically imported only on `--watch`. |
| Core path & error utilities | `src/paths.ts`, `src/errors.ts` | Platform-independent POSIX/drive/UNC path operations, `DartBindgenError` | Entire `src/` tree | **Verified correct** (necessity); implementation defects in `src/paths.ts:58` (`RC2-019`). |
| Resolution & file identities | `src/resolution/{identities,run,moduleHost,types,declarationFile}.ts` | TypeScript project creation, module/reference resolution, canonical `realpath` identity (D-51), resolution report (I-10) | `src/api/generate.ts`, `src/transpiler.ts`, `src/watch.ts` | **Verified correct** (necessity); defects in `identities.ts:76` (`RC2-019`) and watch symlink cache invalidation (`RC2-008`). |
| Pipeline & symbol generation | `src/transpiler.ts`, `src/engine/phase/{analysis,symbolGeneration,linkerPhase,emitterPhase}.ts` | Symbol extraction, `StatementCache`, semantic pass, linker, backend dispatch | `src/api/generate.ts`, `src/watch.ts`, tests | **Verified correct** (necessity); `StatementCache` defect (`RC2-009`). |
| Parser & IR | `src/engine/parser/**`, `src/ir/**`, `src/symbol/**` | TypeScript AST → IR declarations/types, checker-inferred types (`inferred.ts`, D-53), export graph (`exports.ts`) | `symbolGeneration.ts`, `linkerPhase.ts`, emitters | **Verified correct** (necessity); defects in `inferred.ts` (`RC2-017`), `exports.ts`/`routes.ts` interaction (`RC2-001`). |
| Semantic layer | `src/engine/semantic/{run,merge,globals,names,shape,keywords,types}.ts`, `src/engine/alias/register.ts` | Global merging, class+interface merging (D-60), anonymous canonicalization, semantic naming, alias minting | `linkerPhase.ts`, `watch.ts` | **Incomplete** (dead export `runSemanticPass` in `run.ts`, `RC2-024`; merge bug `RC2-007`). |
| `package:js` backend | `src/engine/emitter/packagejs/{index,declarations,types,library,program,routes,publicNames,support,text}.ts` | Emits `package:js` bindings + shared route/export/public-name planners used by both backends | `emitterPhase.ts`, `jsinterop` backend | **Incomplete** (module-level mutable `activeProgram` violates D-20, `RC2-014`; multiple PJS/EXP defects). |
| `dart:js_interop` backend | `src/engine/emitter/jsinterop/{index,declarations,types,overloads,support,names,webTypes}.ts` | Default `2.0.0` backend emitting `dart:js_interop` + `package:web` + literal-keyed overloads (D-57) | `emitterPhase.ts` | **Verified correct** (necessity); OVL/D-50/barrel defects (`RC2-002`, `RC2-005`, `RC2-006`, `RC2-018`). |
| Reporting | `src/reporting/{format,linker,path,run}.ts` | Shared report formatter (`formatReport` / CLI) and Windows native path display | `src/api/format.ts`, `src/cli.ts`, `src/cliWatch.ts` | **Incomplete** (dead export `reportGenerationFailures` in `run.ts`, `RC2-024`; `nativePathsInLine` bug `RC2-019`). |
| Dev/verification tools (unshipped) | `tools/{dart.ts,tier.mjs,realPackages.ts,browserTypes.ts,webTypes.ts,bench.ts,graph.ts,ir.ts}` | Dart SDK invocation, cross-platform tier runner, 26-package harness, SDK type validators, watch benchmark, graph/IR inspection (D-13) | `package.json` scripts, CI, developers | **Verified correct** — all excluded from published tarball (`files: ["dist", "README.md", "LICENSE"]`). |
| Build & CI config | `package.json`, `tsup.config.ts`, `tsconfig.json`, `tsconfig.core.json`, `vitest.config.ts`, `.gitattributes`, `.gitignore`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml` | Build, typecheck, browser core boundary check (`tsconfig.core.json`), LF line endings, CI workflow | Build & CI | **Verified correct** (with `package.json` version still `1.1.1` pre-release; `clean` script uses POSIX `rm -rf` as noted in WFX). |
| Corpus & fixtures | `def_files/**` (exact count: **1,773** `.d.ts` files), `docs/history/legacy/` | Reference/synthetic test inputs and read-only historical exhibit (D-29) | Test suites | **Verified correct** — excluded from npm package. |

---

## 2. Dependency Necessity Review (`package.json`)

### Production dependencies (shipped)
| Dependency | Version spec | Locked | Used by | Needed? | Notes |
|---|---|---|---|---|---|
| `chokidar` | `^4.0.3` | `4.0.3` | `src/cliWatch.ts` (lazy-imported only in `--watch`) | Yes | Isolated from `dist/index.js` and `dist/node.js`. |
| `fast-glob` | `^3.3.3` | `3.3.3` | `src/api/inputs.ts` (`collectInputs`) | Yes | Node adapter only (`dist/node.js`, `dist/cli.js`). |
| `ts-morph` | `^27.0.2` | `27.0.2` | Core pipeline (`src/resolution/`, `src/engine/`, `src/api/tsHost.ts`) | Yes | Pulls `@ts-morph/common@0.29.0 -> minimatch@10.2.6` (2 moderate advisories, `RC2-021`). |
| `typescript` | `^6.0.2` | `6.0.2` | Core parser/checker + `getStandardLibrary()` (`ts-morph` peer) | Yes | Clean. |
| `yargs` | `^17.7.2` | `17.7.2` | `src/cli.ts` | Yes | CLI entry only (`dist/cli.js`). |

### Dev dependencies (unshipped)
- `dart_bindgen_1_1_1` (`npm:dart_bindgen@1.1.1`): pinned parity oracle for `test:parity`. Needed.
- `esbuild`, `tsup`, `tsx`, `vitest`, `vite`, `@vitest/coverage-v8`, `jsdom`, `@types/node`, `@types/yargs`, `@viz-js/viz`: build, test, browser bundling, graph tool. Note `vite`, `jsdom>ws`, `jsdom>parse5` carry dev-only advisories (`RC2-021`).

---

## 3. Dead Code & Cleanup Recommendations (Never Actions)

Static reachability scan across all `src/`, `tools/`, and `test/` files (verified via symbol grep and file import graph):

- **0 unreachable `.ts` files** in `src/` (every file in `src/` is imported by an entry point or sibling module).
- **2 dead exported functions with 0 callers anywhere (`RC2-024`, cleanup recommendation):**
  1. `src/reporting/run.ts:37` — `export function reportGenerationFailures(...)`: 1 occurrence in the entire repo (its own declaration). Left over after `API-1` moved CLI error reporting onto `formatReport()`.
  2. `src/engine/semantic/run.ts:27` — `export function runSemanticPass(...)`: 1 occurrence in the entire repo (its own declaration). All callers (`linkerPhase.ts`, `watch.ts`, tests) invoke `runSemanticPassOnDraft(...)` directly.
- **9 unnecessarily exported internal symbols** (used only inside their own defining file; owner decision whether to unexport): `src/api/format.ts:runDataOf`, `src/api/generate.ts:InternalOptions`, `src/api/stdlib.ts:STANDARD_LIBRARY_DIRECTORY`, `src/paths.ts:rootLength`, `src/engine/semantic/globals.ts:isGlobalMergeable`, `src/engine/parser/type/typeRefernce.ts:collectReference`, `src/engine/emitter/jsinterop/declarations.ts:isInteropKey`, `src/engine/emitter/jsinterop/declarations.ts:isInteropPath`, `src/transpiler.ts:writeAllFiles`.

---

## 4. Coverage Table (Pass 1)

| Target | Files / Scope | How inspected | Status |
|---|---|---|---|
| `package.json`, `tsup.config.ts`, `tsconfig*.json`, `vitest.config.ts`, `.gitattributes`, `.gitignore`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml` | 9 config files | Line-by-line read | Verified |
| `tools/*.{ts,mjs}` | 8 tool files | Line-by-line read | Verified |
| `src/**/*.ts` reachability & exports | 111 files (25,867 lines) | Programmatic import/export reachability check + targeted reads | Verified |
| `def_files/` count | 1,773 `.d.ts` files | `find def_files -name '*.d.ts'` exact count | Verified |
| `pnpm-lock.yaml` dependency tree | Prod + dev lockfile | Static grep + `pnpm audit --json` | Verified |
