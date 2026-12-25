# Pass 1: Inventory and Necessity (`7f6e6e8..01ceeb2`)

## Summary of Changes

Commit range `7f6e6e8..01ceeb2` comprises 12 commits across briefs `HG-9`, `HG-10`, `HG-11`, the `2.0.0` release-prep commit (`110d1f2`), and the `VFY-004` Linux/Node 22 watch follow-up (`01ceeb2`), touching 116 files (+5,904 / -882 lines).

### Added Production / Config Files

| File | Purpose | Reachability / Necessity | Verdict |
|---|---|---|---|
| `src/engine/semantic/identity.ts` (129 lines) | Structural type-identity comparison (`typeIdentity`) for declaration merging (`D-60`, `RC2-007`) | Imported by `src/engine/semantic/merge.ts`; necessary to compare aliased, union, array, and function types under TS2717 | Verified correct |
| `pnpm-workspace.yaml` (5 lines) | `ignoredBuiltDependencies: [esbuild]` + dev-only override `"jsdom>parse5": ^8.1.1` | Clears dev-only high advisory `GHSA-wp8c-jm64-5g84` (`RC2-021`, `HD-12`); not shipped in npm tarball (`files: ["dist"]`) | Verified correct |

### Added Fixtures and Tests

| Path | Purpose | Consumers | Verdict |
|---|---|---|---|
| `def_files/synthetic/hg9/` (20 files) | Synthetic `.d.ts` fixtures + `package:js`/`js_interop` Dart runtime probes for `HG-9` (`RC2-001`–`RC2-007`, `RC2-018`, `VFY-003`) | Wired into `test/dart/fixtures.ts` (`hg9`, `hg9_root`), `test/dart/baseline.json`, `test/dart/dart-gate.test.ts`, `test/dart/jsinterop-gate.test.ts`, and `test/api/parity-allowlist.json` | Verified correct |
| `def_files/synthetic/hg10/` (10 files) | Synthetic `.d.ts` fixtures + `package:js` runtime probe for `HG-10` (`RC2-010`–`RC2-012`, `RC2-015`, `RC2-016`) | Wired into `test/dart/fixtures.ts` (`hg10`, `hg10_barrel`), `test/dart/baseline.json`, `test/dart/dart-gate.test.ts`, and `test/api/parity-allowlist.json` | Verified correct |
| `test/decl/names-exports-merge.test.ts` (344 lines) | Unit tests for `HG-9` | Executed by `pnpm test` | Verified correct |
| `test/decl/hg10.test.ts` (252 lines) | Unit tests for `HG-10` | Executed by `pnpm test` | Verified correct |
| `test/dart/inferred-and-paths.test.ts` (72 lines) | Dart analyze gate for `RC2-017` inferred types and `RC2-013`/`RC2-019` paths | Executed by `pnpm test:dart` (`package.json`) | Verified correct |
| `docs/hardening/audits/04-release-7f6e6e8/` & `docs/hardening/milestones/HG-{9,10,11}.md` | D3 audit intake records and briefs | Referenced by `docs/hardening/README.md`, `findings.md`, `decisions-log.md` | Verified correct |

### Verification of `RC2-024` (Dead Exported Functions)

- Static grep across `src/`, `tools/`, and `test/` for `reportGenerationFailures` and `runSemanticPass`: **0 occurrences** (removed from `src/reporting/run.ts` and `src/engine/semantic/run.ts`).
- Reachability scan across all 27 modified `src/` files:
  - **0 dead functions** (no newly added or retained exported symbol has 0 usages in its own file + the rest of the repo).
  - 16 internal helper types/functions remain `export`ed while having only same-file callers (`isInteropKey`, `isInteropPath`, `JsInteropOptions`, `DeclaredNames`, `TopLevelNaming`, `PublicNamePlan`, `EmitNote`, `ListElement`, `SdkMapping`, `platformMapping`, `InferredDeclaration`, `StatementCacheEntry`, `rootLength`, `RunReport`, `ReportOptions`, `WatchSessionOptions`), plus 2 intentionally exported public types in `src/api/node.ts` (`OutputFile`, `WriteOptions`). None is dead code; keeping them is an owner decision (not a defect).

**`RC2-024` status:** **Fixed** (**Verified correct**, static evidence).

## Coverage Table (Pass 1)

| Target | Method | Status |
|---|---|---|
| `git diff --name-status 7f6e6e8..01ceeb2` (116 files) | Full inventory | Done |
| `src/engine/semantic/identity.ts` (129 lines) | Full read | Done |
| `src/reporting/run.ts` (49 lines), `src/engine/semantic/run.ts` (307 lines) | Full read + grep | Done |
| `pnpm-workspace.yaml` (5 lines), `package.json` (109 lines) | Full read | Done |
| All 27 modified `src/` files (export reachability) | Automated regex scan + same-file count | Done |
| `def_files/synthetic/hg9/`, `def_files/synthetic/hg10/` wiring | Grep across `test/` | Done |
