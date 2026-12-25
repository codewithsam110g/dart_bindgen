# Audit Summary — `dart_bindgen` 2.0.0 Candidate (`7f6e6e8`)

## Release Verdict

**NO-GO (not release-ready at `7f6e6e8`).**

Commit `7f6e6e8` has solid foundations (clean ESM/CJS-free browser core, zero leaked internal types in `.d.ts`, zero secrets or AI attribution, effective hostile-comment/string escaping), **but ships 1 critical and 12 high defects** in the headline `2.0.0` features — including a **silent runtime crash** under `--root-is-default` on dual default+named exports (`RC2-001`, confirmed in Node and headless Chrome), **broken Dart analysis/compilation** on OVL barrels (`RC2-002`), dropped facets on `export default`/`export =` barrels already hitting in-repo Three.js `ModelNode.dart` (`RC2-003`), broken explicit `export {}` over `export *` (`RC2-004`), OVL owner-name and D-50 cross-key compilation failures (`RC2-005`, `RC2-006`), `I-20` false merge rejections (`RC2-007`), two D-16 watch-mode divergences (`RC2-008`, `RC2-009`), three `package:js` PJS compilation failures (`RC2-010`–`RC2-012`), and public API path traversal in `writeFiles` and `linkPackage` (`RC2-013`). Fix all P0/P1 findings (plus `RC2-020` `README.md` contradictions and `RC2-021` `minimatch` patch) before cutting `2.0.0`.

---

## Counts by Severity

| Severity | Count | Finding IDs |
|---|---|---|
| **Critical (P0)** | **1** | `RC2-001` |
| **High (P1)** | **12** | `RC2-002`, `RC2-003`, `RC2-004`, `RC2-005`, `RC2-006`, `RC2-007`, `RC2-008`, `RC2-009`, `RC2-010`, `RC2-011`, `RC2-012`, `RC2-013` |
| **Medium (P2)** | **8** | `RC2-014`, `RC2-015`, `RC2-016`, `RC2-017`, `RC2-018`, `RC2-019`, `RC2-020`, `RC2-021` |
| **Low (P3)** | **3** | `RC2-022`, `RC2-023`, `RC2-024` |
| **Total** | **24** | **13 P0/P1** · **11 P2/P3** |

---

## Counts by Category

| Category | Count | Finding IDs |
|---|---|---|
| **Implementation** | 18 | `RC2-001`–`RC2-012`, `RC2-014`–`RC2-017`, `RC2-019`, `RC2-022` |
| **Security** | 2 | `RC2-013`, `RC2-021` |
| **IVI (Docs / Spec)** | 3 | `RC2-018`, `RC2-020`, `RC2-023` |
| **Inventory** | 1 | `RC2-024` |
| **Deployment** | 0* | (*Release-procedure & tarball doc gaps folded into `RC2-023` and `05_DEPLOYMENT.md`) |

---

## Recommended Fix Groups (Batch Together)

1. **Fix Group 1 — Export Routing & Barrel Public Names (`RC2-001`, `RC2-002`, `RC2-003`, `RC2-004`):**
   Re-sort routes after `rootIsDefault` stripping (`routes.ts`); expose target-aware overload Dart names to `planPublicNames` and `explicitExportOrigins`; export all emitting head facets for `export default` / `export =` (`publicNames.ts`); key `explicitExportOrigins` by emitted Dart names (`packagejs/index.ts`).
2. **Fix Group 2 — `dart:js_interop` OVL & D-50 Restatement (`RC2-005`, `RC2-006`, `RC2-018`):**
   Reserve `owner.dartName` in `nameMemberOverloads`; require `>= 2` distinct literals in `keyLiterals`; group inherited members by emitted Dart name (not JS key) in `conflictingMembers`.
3. **Fix Group 3 — Semantic Merging & Inferred Types (`RC2-007`, `RC2-017`):**
   Include `isStatic` and normalize `visibility ?? "public"` in `mergeNamedMembers`; add `isBigInt()`, `isNull()`, `isUndefined()`, and nullable union handling to `lowerInferredType`.
4. **Fix Group 4 — Watch Mode D-16 Equivalency (`RC2-008`, `RC2-009`):**
   Invalidate resolutions/canonical caches on absent changed paths & track symlinked dependency dirs in `WatchSession`; include initializer tokens in `valueTokensOf` for `StatementCache`.
5. **Fix Group 5 — `package:js` PJS Hardening (`RC2-010`, `RC2-011`, `RC2-012`, `RC2-014`, `RC2-015`, `RC2-016`):**
   Transitive effective override bounds; nullable + defaulted `widenToBound`; preserve ancestor kind across renamed extensions & check Dart names/collisions; check cycles on `extends`; drain `context.notes` in `planPublicNames`; eliminate module-level `activeProgram` (D-20).
6. **Fix Group 6 — Public API Security, Paths & Test Guard (`RC2-013`, `RC2-019`, `RC2-022`):**
   Enforce path containment in `writeFiles`, reject `.`/`..` segments in `linkPackage`, contain/reject cross-drive `deriveOutputPath`; fix UNC `join`, root-slash `canonicalOf`, empty `MemoryFileSystem`, and Windows `nativePathsInLine`; fix 3-group regex destructuring in `package.test.ts`.
7. **Fix Group 7 — Dependencies, Docs & Cleanup (`RC2-020`, `RC2-021`, `RC2-023`, `RC2-024`):**
   Update `@ts-morph/common` to `0.29.1` (+ devDependencies) via lockfile refresh; fix `README.md` contradictions and secondary/release docs; remove dead exports `reportGenerationFailures` and `runSemanticPass`.
