Skill loaded: `<skills>/audit/SKILL.md` — five passes in order: (1) Inventory and necessity, (2) IVI — intent vs implementation, (3) Implementation defects, (4) Deployment, (5) Security.

# Audit Plan: Closing Audit of `dart_bindgen` `2.0.0` Candidate (`01ceeb2`)

- **Audit kind:** `closing` (closing audit of the `HG-9`, `HG-10`, `HG-11` fix round following audit `04-release-7f6e6e8`)
- **Audited commit:** `01ceeb25374220482fc3bcb4c612341e5802ae30` (`01ceeb2`, `dev`), compared against pre-fix commit `7f6e6e8` and published `dart_bindgen@1.1.1`
- **Finding prefix:** `CL5` (`CL5-001`, …)
- **Audit folder:** `audit/05-closing-01ceeb2/` (confirmed git-ignored in both worktree and main checkout)
- **Scratch/temp area:** `/tmp/audit05-*` only; tracked files and git state strictly read-only

## Method and Constraints

- **No subagents:** every file, diff, reproducer, variation, and test is read and executed directly in this session.
- **Session memory status:** no project memory loaded; global user working rules and repository `AGENTS.md` are active in context. No prior audit conclusions, planner verification verdicts, or implementer reports are trusted without re-deriving evidence directly from commit `01ceeb2`.
- **Evidence discipline:** every claim is labelled **Verified correct · Incorrect · Incomplete · Blocked · Unverified**, with static evidence, runtime evidence, and live-deployment evidence kept strictly separate.
- **Falsification:** every candidate finding is tested against counter-hypotheses before being kept, and classified as **incomplete fix**, **regression**, or **pre-existing** (older than this round).
- **Machine rules:** `command ls` / `find` only; headless Chrome with throwaway `/tmp/audit05-*` profile only when runtime browser checks are needed; no background processes left running; avoid heavy full-corpus runs (`test:stress`, `test:parity`, `real-packages`) unless targeted by a specific finding or regression check.

## Scope

### In scope
1. **All 26 closing-audit register rows** in `docs/hardening/findings.md`: `RC2-001` through `RC2-024`, `VFY-003`, and `VFY-004`, marked `Fixed (HG-9)`, `Fixed (HG-10)`, `Fixed (HG-11)`, or `Fixed (HG-11, follow-up)`.
   - Re-run every audit-04 reproduction (and build fresh reproductions for `VFY-003` and `VFY-004`).
   - Construct adversarial variations for each row (other member/declaration kinds, deeper inheritance chains, the other target backend, multi-file barrels, watch mode, hostile/edge inputs) to catch narrow fixes.
   - Check runtime behavior under `dart2js` (Node / headless Chrome) and `dart2wasm` where a claim involves runtime dispatch or interop legality.
   - Check whether the added tests and `test/api/parity-allowlist.json` entries genuinely fail without the fix.
2. **All code changed in `7f6e6e8..01ceeb2`**, especially merge boundaries where HG-9, HG-10, and HG-11 interact (`packagejs/`, `jsinterop/`, `semantic/merge.ts`, `semantic/identity.ts`, `watch.ts`, `cliWatch.ts`, `symbolGeneration.ts`, `api/`, `paths.ts`, `resolution/`, `reporting/`).
3. **Regressions against `7f6e6e8` and `1.1.1`** (compilation failures, lost/changed names, silently dropped members, watch vs cold divergence).
4. **Deferred/Accepted rows & open issues** (`REL-010`, `REL-011`, `REL-013`; `I-21`–`I-24`; `RS-*`): not re-raised as new findings unless a fix in this round made one worse, a deferral trigger has already fired, or severity is materially higher than recorded.
5. **2.0.0 release readiness:** packed npm tarball (`pnpm build && npm pack`), `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `pnpm audit`, `README.md` ("Upgrading to 2.0.0" and feature claims), `CHANGELOG.md`, `docs/procedures/release.md`, and decision index/log integrity (`d3-check-decisions`).

### Out of scope
- `docs/history/legacy/` (exhibit, D-29)
- Third-party typings under `def_files/` as code
- External site and bindings repositories
- Actual npm publishing, git tagging, pushing, or filing upstream issues

## Work Sections and Deliverables

1. `02_INVENTORY.md` — Pass 1: Inventory and necessity of changes in `7f6e6e8..01ceeb2` (new modules, helpers, `pnpm-workspace.yaml`, fixtures, dead-code cleanup verification for `RC2-024`, reachability of new exports).
2. `03_IVI.md` — Pass 2: Intent vs implementation against `D-62`, `D-63`, `D-64`, `HD-30`, refined decisions (`D-16`, `D-20`, `D-40`, `D-48`–`D-60`, `HD-12`, `HD-17`–`HD-18`), `HG-9`/`HG-10`/`HG-11` briefs, `README.md`, `CHANGELOG.md`, `docs/hardening/findings.md`, and secondary docs (`RC2-020`, `RC2-023`).
3. `04_IMPLEMENTATION.md` — Pass 3: Line-by-line review, 26-row verification + adversarial variations, merge-boundary interactions, regression checks vs `7f6e6e8` and `1.1.1`, runtime probes (`dart2js` / `dart2wasm`), and test/allowlist strength checks (`RC2-001`–`RC2-019`, `RC2-022`, `VFY-003`, `VFY-004`).
4. `05_DEPLOYMENT.md` — Pass 4: Packed npm tarball inspection and out-of-repo smoke test (CLI + both library entries), `package.json` metadata/exports, `docs/procedures/release.md`, CI/cross-platform considerations (including `VFY-004` on Linux/Node 22 and Windows path handling).
5. `06_SECURITY.md` — Pass 5: Path traversal and containment (`writeFiles`, `linkPackage`, `deriveOutputPath` cross-drive/UNC, `RC2-013`, `RC2-019`), dependency advisories (`pnpm audit` prod and dev, `pnpm-workspace.yaml` overrides, `RC2-021`), and injection/escaping checks in changed emitter paths.
6. `findings.md` & `findings.json` — All confirmed/probable `CL5-NNN` findings in the required schema.
7. `MASTER.md` — Opens with the 26-row closing-audit verification table (`Fixed` / `Incomplete` / `Not fixed` with independent evidence), followed by prioritized `CL5` findings (`P0`/`P1` first), coverage achieved vs denominator, uncovered items, and final release recommendation (`ship`, `ship after named fixes`, or `do not ship`).
8. `summary.md` — Severity/category counts, fix groupings, and verdict.

## Coverage Denominator

Every file in the denominator below will be accounted for in the area reports (read in full, read by full diff + surrounding context, or verified mechanically). Deferred areas stay in the denominator.

### A. Modified `src/` files in `7f6e6e8..01ceeb2` (27 files, 15,687 total lines)

| File | Total lines | Planned reading method |
|---|---:|---|
| `src/api/memory.ts` | 148 | Full read + diff |
| `src/api/node.ts` | 161 | Full read + diff |
| `src/api/types.ts` | 269 | Full read + diff |
| `src/cli.ts` | 344 | Diff + call-site context |
| `src/cliWatch.ts` | 137 | Full read + diff |
| `src/engine/emitter/jsinterop/declarations.ts` | 2,054 | Full diff + full read of conflict/heritage/member/overload sections |
| `src/engine/emitter/jsinterop/index.ts` | 375 | Full read + diff |
| `src/engine/emitter/jsinterop/overloads.ts` | 380 | Full read + diff |
| `src/engine/emitter/packagejs/declarations.ts` | 3,918 | Full diff + full read of heritage, override, generics, member-kind, and extension sections |
| `src/engine/emitter/packagejs/index.ts` | 667 | Full read + diff |
| `src/engine/emitter/packagejs/program.ts` | 342 | Full read + diff |
| `src/engine/emitter/packagejs/publicNames.ts` | 385 | Full read + diff |
| `src/engine/emitter/packagejs/routes.ts` | 184 | Full read + diff |
| `src/engine/emitter/packagejs/types.ts` | 1,153 | Full diff + full read of bound/widening/default/alias sections |
| `src/engine/parser/type/inferred.ts` | 230 | Full read + diff |
| `src/engine/phase/emitterPhase.ts` | 239 | Full read + diff |
| `src/engine/phase/symbolGeneration.ts` | 830 | Full diff + full read of `StatementCache` / checker invalidation |
| `src/engine/semantic/identity.ts` | 129 | Full read (new file) |
| `src/engine/semantic/merge.ts` | 792 | Full read + diff |
| `src/engine/semantic/names.ts` | 657 | Full diff + full read of overload/underscore naming |
| `src/engine/semantic/run.ts` | 307 | Full diff + reachability check |
| `src/paths.ts` | 129 | Full read + diff |
| `src/reporting/path.ts` | 39 | Full read + diff |
| `src/reporting/run.ts` | 49 | Full read + diff |
| `src/resolution/identities.ts` | 142 | Full read + diff |
| `src/resolution/run.ts` | 508 | Full diff + surrounding resolution/invalidation logic |
| `src/watch.ts` | 1,119 | Full read + diff |

### B. Key unmodified `src/` touchpoints checked for P6 / interaction gaps
- `src/symbol/exports.ts` (857 lines) — export graph & default/star/explicit routes
- `src/engine/semantic/keywords.ts` (129 lines) — leading-`_` and keyword allocation
- `src/engine/emitter/jsinterop/names.ts` (42 lines) — `$name` leading-`_` overload naming
- `src/engine/emitter/packagejs/library.ts` (458 lines) — `show`/`hide`, support re-exports, imports
- `src/engine/parser/type/typeQuery.ts` (84 lines) — `typeof` lowering vs `inferred.ts` (check RS-35 boundary)
- `src/api/generate.ts` (170 lines) & `src/api/inputs.ts` (145 lines) — API validation and error handling

### C. Modified `test/` and synthetic fixture files (19 test files, 6,365 lines + `def_files/synthetic/hg9/`, `hg10/`)
- Full read of `test/decl/names-exports-merge.test.ts`, `test/decl/hg10.test.ts`, `test/decl/inferred-types.test.ts`, `test/dart/inferred-and-paths.test.ts`, `test/api/package.test.ts`, `test/api/node.test.ts`, `test/api/memory.test.ts`, `test/api/paths.test.ts`, `test/api/generate.test.ts`, `test/api/parity-allowlist.json`, `test/dart/baseline.json`, and diffs of `test/watch-differential.test.ts`, `test/watch.test.ts`, `test/cli.test.ts`, `test/dart/dart-gate.test.ts`, `test/dart/jsinterop-gate.test.ts`, `test/dart/fixtures.ts`, `test/decl/construction.test.ts`, `test/api/cli-boundary.test.ts`.
- Full read of `def_files/synthetic/hg9/**` and `def_files/synthetic/hg10/**`.

### D. Docs, packaging, dependencies, and release artifacts
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` (diff + `pnpm audit`), `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `ROADMAP.md`, `docs/README.md`, `docs/architecture.md`, `docs/roadmap.md`, `docs/process.md`, `docs/decisions.md`, `docs/decisions-log.md`, `docs/hardening/decisions.md`, `docs/hardening/decisions-log.md`, `docs/hardening/findings.md`, `docs/issues.md`, `docs/procedures/release.md`, `docs/v2-real-packages.md`.
- Built/packed artifact via `pnpm build && npm pack` into `/tmp/audit05-pack` and out-of-repo smoke tests.
- Targeted checks against `git archive 7f6e6e8` (`/tmp/audit05-old`), published `dart_bindgen@1.1.1`, and the read-only 26 real packages at `<real-packages>`.
