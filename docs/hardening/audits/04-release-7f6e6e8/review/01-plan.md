Skill loaded: `<skills>/audit/SKILL.md` — five passes in order: (1) Inventory and necessity, (2) IVI — intent vs implementation, (3) Implementation defects, (4) Deployment, (5) Security.

# Audit Plan: `dart_bindgen` 2.0.0 release candidate (`7f6e6e8`)

- **Date:** 2026-12-25
- **Audited commit:** `7f6e6e8` (`dev` / worktree branch `t3/audit-04-2-0-0-release-audit-audit-skill`)
- **Delta audited:** `v1.1.1..7f6e6e8` (66 commits total: 1 on `v1.1.1..main` and 65 on `main..7f6e6e8`; 227 files changed, +14,577 / -1,754 lines), read against the full repository where the delta interacts with pre-existing code.
- **Audit kind:** `release`
- **Finding-ID prefix:** `RC2` (`RC2-001`, …)
- **Method notes:** Fresh session with **memory off** (no project memory loaded) and **no subagents** (all code read and probes executed directly by the auditor). Read-only on tracked files, git state, and remotes. Reproducers and build artifacts kept under `audit/04-release-7f6e6e8/repro/` and `/tmp/audit04-*`.
- **Scope/premise check:** The request is well-scoped and sound. Minor factual note: `00_REQUEST.md` says "64 commits, 226 files"; the actual `v1.1.1..7f6e6e8` range has 66 commits (65 since `main`) and 227 files changed. No pushback on scope or premise; proceeding directly per pre-approved plan.

## Scope

### In scope
1. **Pass 1 — Inventory and necessity (`02_INVENTORY.md`):** All top-level components, `src/` modules, `tools/`, config/build files, dependencies (`package.json`, `pnpm-lock.yaml`), CI workflows, and active documentation; dead code, unused exports, duplicate implementations, stale artifacts.
2. **Pass 2 — Intent vs implementation (`03_IVI.md`):** Mechanical check (`d3-check-decisions`), full review of `docs/decisions.md`, `docs/decisions-log.md` (especially D-37..D-61 and refined entries), `docs/hardening/decisions.md` + `decisions-log.md`, `docs/issues.md`, `docs/architecture.md`, `docs/process.md`, `docs/roadmap.md`, `docs/v2-real-packages.md`, `docs/procedures/release.md`, `docs/milestones/` (API-1..3, PJS, I-04, I-08..11, I-20, OVL, EXP, STR, WIN, WFX), `CLAUDE.md`, `README.md`, `CHANGELOG.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `AGENTS.md`. Flag both code violating intent and docs that contradict code or each other. Note design disagreements separately.
3. **Pass 3 — Implementation defects (`04_IMPLEMENTATION.md`):** Deep line-by-line review + adversarial synthetic and real-package runtime probes (Dart 3.13.5 `dart analyze`, `dart compile js`, `dart compile wasm`, Node / headless Chrome, plus `1.1.1` differential checks) across all seven high-risk areas:
   - **Area 1 — Merging and identity:** `src/engine/semantic/merge.ts`, `src/resolution/identities.ts`, `src/resolution/run.ts`, `src/engine/parser/type/inferred.ts`, `src/engine/parser/type/typeRefernce.ts`, `src/engine/parser/{class,signature,variable}.ts`.
   - **Area 2 — Names and exports:** `src/engine/emitter/jsinterop/overloads.ts`, `src/engine/semantic/names.ts`, `src/engine/emitter/jsinterop/declarations.ts` (D-50 restatement & D-57 overloads), `src/symbol/exports.ts`, `src/engine/emitter/packagejs/{routes,publicNames,index}.ts`, `src/engine/emitter/jsinterop/index.ts`.
   - **Area 3 — `package:js` compiling output:** `src/engine/emitter/packagejs/{declarations,types,library,program,support}.ts`, `src/engine/alias/register.ts`.
   - **Area 4 — Public API (2.0.0 semver freeze):** `src/api/{index,generate,types,memory,stdlib,tsHost,reports,format,node,inputs,paths}.ts`, `src/paths.ts`, `src/errors.ts`, `src/reporting/{format,linker,path,run}.ts`, `src/cli.ts`, `src/cliOptions.ts`, `src/cliWatch.ts`, `src/transpiler.ts`.
   - **Area 5 — Watch mode (D-16):** `src/watch.ts` and interactions with D-51 identities, D-53 inferred types, D-57 overloads, D-58/D-59 exports, D-60 merging.
   - **Area 6 — Resolution report (I-10) & Windows CLI/tooling (I-12..I-15):** `src/resolution/run.ts`, `src/reporting/path.ts`, `tools/dart.ts`, `tools/tier.mjs`, `tools/realPackages.ts`.
   - **Area 7 — Tests & parity allow-list:** `test/api/parity-allowlist.json`, `test/api/*.test.ts`, `test/watch-differential.test.ts`, `test/decl/{pjs,inferred-types,export-dispatch}.test.ts`, `test/jsinterop-backend.test.ts`, `test/linker/{resolution,semantic,export-graph}.test.ts`, `test/stress.test.ts`.
   - **Cross-feature interaction probes:** Merged class+interface with literal overloads; restated members under symlinked path; inferred types inside merged class+interface / heritage / overrides; default export of merged class or namespace under `--root-is-default`; non-identifier export routes with `--root-is-default`; literal overloads with hostile/special strings or Dart keywords or collisions; watch-mode edits across every new feature.
4. **Pass 4 — Deployment & release readiness (`05_DEPLOYMENT.md`):** `package.json`, `tsup.config.ts`, `tsconfig.json`, `tsconfig.core.json`, `.gitattributes`, `.gitignore`, `.github/workflows/ci.yml`, `npm pack --dry-run` and packed tarball inspection (into `/tmp/audit04-*`), `exports`/`types`/`engines`/`bin`, `CHANGELOG.md` and `README.md` "Upgrading to 2.0.0", D-04 attribution scan across `v1.1.1..7f6e6e8` code/comments/commits, `docs/procedures/release.md`.
5. **Pass 5 — Security (`06_SECURITY.md`):** Code injection / comment-escape / `@JS` / `dart:js_interop_unsafe` / `js_util` injection in new code (literal overload names, inferred type comments, PJS `BOUND_WIDENED` / override doc comments, export routes with `--root-is-default`, public-name aliases, symlink traversal in `identities.ts` and `writeFiles`), `FileSystem` / `memory.ts` / `tsHost.ts` path-handling trust boundaries, secrets/private-data scan in tree and `v1.1.1..7f6e6e8` git history, dependency advisory audit (`pnpm audit` offline/read-only check or lockfile inspection), browser bundle isolation.

### Out of scope
- `docs/history/legacy/` (exhibit, D-29)
- Third-party typings in `def_files/` (used as read-only inputs only)
- Separate site (`dart_bindgen-site`) and bindings (`dart_bindgen-bindings`) repositories
- Publishing, tagging, pushing, or mutating any remote or tracked file

### Known / excluded (not re-raised unless regressed, worsened, or deferral trigger fired)
- Open/deferred rows in `docs/issues.md`: `I-21`, `RS-01`, `RS-02`, `RS-04`, `RS-06`, `RS-07`, `RS-09`..`RS-12`, `RS-14`..`RS-24`, `RS-26`..`RS-31`, `RS-33`, `RS-34`
- Deferred rows in `docs/hardening/findings.md`: `REL-010`, `REL-011`, `REL-013`
- Previous audit `03-release-62f9beb` findings (handled; not copied)

## Evidence labels

Every claim is labelled:
- **Verified correct** | **Incorrect** | **Incomplete** | **Blocked** | **Unverified**
- Evidence classes kept strictly separate: **[static]** (code/doc reading, typechecking, static analysis), **[runtime]** (CLI/API execution, `dart analyze`, `dart compile js`, `dart compile wasm`, Node/headless Chrome execution), **[live-deployment]** (N/A for this pre-release audit; queued for post-publish check if needed).

## Coverage denominator

The denominator comprises every production source file in `src/` (111 files, 25,867 lines), every tooling script in `tools/` (9 files, 952 lines), build/CI/package configs (8 files), active intent/release documentation (~35 files), and the `v1.1.1..7f6e6e8` test delta (63 test/fixture-config files).

| Bucket | Files | Lines | Planned reading method |
|---|---:|---:|---|
| Changed `src/` files in `v1.1.1..7f6e6e8` (core delta) | 56 | 19,218 | Line-by-line full read of every new file and every changed/interacting function in modified files (`src/api/*`, `src/resolution/*`, `src/engine/semantic/*`, `src/engine/parser/type/inferred.ts`, `typeRefernce.ts`, `src/engine/emitter/jsinterop/{overloads,declarations,index,types}.ts`, `src/engine/emitter/packagejs/{declarations,types,library,index,routes,publicNames,program,support}.ts`, `src/symbol/exports.ts`, `src/watch.ts`, `src/reporting/*`, `src/cli*.ts`, `src/paths.ts`, `src/errors.ts`, `src/transpiler.ts`) |
| Unchanged `src/` files interacting with delta | 55 | 6,649 | Targeted full-function reads where delta calls/depends on them (`src/ir/*`, `src/engine/alias/*`, `src/engine/phase/{linkerPhase,symbolGeneration}.ts`, `src/engine/semantic/{globals,keywords,run,types}.ts`, `src/engine/emitter/packagejs/{text,markers,typedefs}.ts`, `src/symbol/{fqn,resolve,table}.ts`); static scan of remaining parsers/registries (`browserTypes.ts`, `webTypes.ts`) |
| `tools/` (changed + unchanged) | 9 | 952 | Line-by-line read of changed tools (`dart.ts`, `tier.mjs`, `realPackages.ts`, `browserTypes.ts`); inspection of remaining 5 tools for Pass 1/Pass 4 |
| Build, package, CI configs | 8 | ~260 | Line-by-line read (`package.json`, `tsup.config.ts`, `tsconfig.json`, `tsconfig.core.json`, `vitest.config.ts`, `.gitattributes`, `.gitignore`, `.github/workflows/ci.yml`) |
| Intent & release docs | ~35 | ~4,800 | Line-by-line read of `CLAUDE.md`, `AGENTS.md`, `README.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `docs/{README,architecture,decisions,decisions-log,process,roadmap,issues,v2-real-packages}.md`, `docs/hardening/{decisions,decisions-log,findings}.md`, `docs/procedures/release.md`, and milestone briefs in `docs/milestones/` (`API-1..3`, `PJS`, `I-04`, `I-08..11`, `I-20`, `OVL`, `EXP`, `STR`, `WIN`, `WFX`) |
| Test delta & parity allow-list | 63 | ~5,500 | Line-by-line read of `test/api/parity-allowlist.json`, `test/api/{package,core,generate,cli-boundary,browser,readme,parity,symlinks,memory-equals-disk,node}.test.ts`, `test/watch-differential.test.ts`, `test/decl/{pjs,inferred-types,export-dispatch}.test.ts`, `test/jsinterop-backend.test.ts`, `test/linker/{resolution,semantic,export-graph}.test.ts`, `test/stress.test.ts`; audit for weak assertions / masked regressions |
| Runtime & adversarial verification | — | — | Custom `.d.ts` reproducers run through `pnpm dev` / `generate()` in both targets, `dart analyze`, `dart compile js`, `dart compile wasm`, Node / headless Chrome (throwaway profile in `/tmp/audit04-*`), `dart_bindgen@1.1.1` diff comparison, `pnpm build` + `npm pack` smoke test into `/tmp/audit04-*`, targeted runs on `<the pinned 26 packages>` packages |

Note on expensive tiers: per request constraints, `test:stress`, `test:parity`, and `real-packages` will only be run (or run on targeted subsets) when needed to substantiate or falsify a specific finding.
