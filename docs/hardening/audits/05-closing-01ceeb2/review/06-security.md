# Pass 5: Security & Dependency Audit

## 1. Dependency Advisories (`RC2-021`, `HD-12`, `CA-20`)

Executed directly at `01ceeb2`:
- **`pnpm --prod audit --json`** (43 production dependencies): **0 critical, 0 high, 0 moderate, 0 low, 0 info**.
  - `@ts-morph/common` updated to patched release (`minimatch@11.0.10`), clearing both `GHSA-g3hv-75wg-m249` (`CA-20`) and `GHSA-c859-jr93-m5j4`.
- **`pnpm audit --json`** (264 total dependencies including dev): **0 critical, 0 high, 0 moderate, 0 low, 0 info**.
  - `vite` updated to `7.3.8`, `ws` to `8.23.0`, and `pnpm-workspace.yaml` pins dev-only `"jsdom>parse5": ^8.1.1`.
- **`pnpm-workspace.yaml`** is excluded from the shipped npm tarball (`files: ["dist"]`) and does not affect downstream installs.

**`RC2-021` verdict:** **Fixed** (**Verified correct**, runtime evidence).

## 2. Path Containment & Traversal Controls (`RC2-013`, `D-40`)

Audited `src/api/node.ts` (`staysInside`, `writeFiles`), `src/api/memory.ts` (`linkPackage`, `MemoryFiles`), `src/engine/phase/emitterPhase.ts` (`deriveOutputPath`), and `src/paths.ts`:

- **`writeFiles` (`src/api/node.ts:118-161`):**
  - Checks `path.posix.isAbsolute(filePath) || path.win32.isAbsolute(filePath)` and verifies `path.relative(root, path.resolve(root, ...filePath.split("/")))` is non-empty, not absolute, and does not start with `".."`.
  - Validates the entire `files` array *before* creating `directory` or writing any file, throwing `DartBindgenError(..., "INVALID_INPUT")`.
  - Runtime tests verified rejection of `"../escaped.dart"`, `"a/../../escaped.dart"`, `"/abs.dart"`, `"C:/abs.dart"`, `"C:\\x.dart"`, `"\\\\srv\\sh\\x.dart"`, `"\\abs.dart"`, `"."`, and `""`, while allowing safe names such as `"..a.dart"` and `"a/../b.dart"`.
  - Note on `"a\\..\\..\\escaped.dart"` on POSIX vs Windows: on POSIX, `\` is a literal filename character (not a separator), so the file stays strictly inside `root`; on Windows, `path.resolve` treats `\` as a separator and `staysInside` rejects it. Symlinks already pre-existing inside `directory` are intentionally followed (documented at `src/api/node.ts:116`).
- **`linkPackage` (`src/api/memory.ts:122-145`):**
  - Regex `/^(@[^/\s]+\/)?[^/\s@][^/\s]*$/` plus segment check `/^@?\.\.?$/` rejects `"."`, `".."`, `"@scope/.."`, `"@scope/."`, `"@./pkg"`, `"@../pkg"`, `"@/pkg"`, `"a/b"`, `"@scope"`.
  - File path check normalizes stripped relative path and rejects `"."`, `".."`, `"../..."`, and drive/share roots (`rootOf(inside) !== ""`, e.g. `"C:/evil.d.ts"`).
- **`deriveOutputPath` (`src/engine/phase/emitterPhase.ts:207-238`):**
  - Cross-drive Windows dependencies (`D:/lib/dep.d.ts` from `C:/proj`) map to contained relative paths (`D/lib/dep.dart`).
  - Same-drive differing-case paths (`c:/lib/dep.d.ts` from `C:/proj`) normalize cleanly (`lib/dep.dart`).
  - UNC share paths (`//server/share/lib/dep.d.ts`) map cleanly to `server/share/lib/dep.dart` (note `RS-35` records the known TypeScript compiler-layer limit reading UNC shares).

**`RC2-013` verdict:** **Fixed** (**Verified correct**, static + runtime evidence).

## 3. Injection, Escaping & Boundary Hygiene in Changed Emitter Code

- Inspected every new comment, `@JS(...)`, `export`, and `typedef` formatting site introduced in `7f6e6e8..01ceeb2`:
  - `src/engine/emitter/packagejs/index.ts:127,225-232`: `formatExport` passes URIs through `dartString(..., "'")`; `EXPORTS_MARKER` replacement uses a function replacer so `$&`/`$'` in identifiers or file names cannot corrupt output.
  - `src/engine/emitter/packagejs/declarations.ts:1170,2288-2305`: all new comments (`matchBounds`, `renameMembers`) route through `commentLines("//", ...)`, neutralizing lone CR, U+2028, U+2029, and private-use marker code points (`CA-12`, `CA-32`).
  - `src/engine/emitter/packagejs/types.ts:194-200`: `BOUND_WIDENED` inline comments route through `blockComment(...)`, preventing `/*`/`*/` breakouts.
  - `src/engine/emitter/packagejs/publicNames.ts:110,331`: namespace comments and doc comments route through `commentLines` and `dartString`.
- No secrets, credentials, tokens, or personal data found in `git diff 7f6e6e8..01ceeb2`.

## Coverage Table (Pass 5)

| Target | Method | Status |
|---|---|---|
| `pnpm --prod audit --json` & `pnpm audit --json` | Executed | Done |
| `src/api/node.ts`, `src/api/memory.ts`, `src/paths.ts`, `src/engine/phase/emitterPhase.ts` | Full read + traversal tests | Done |
| Comment/string/URI sinks in `7f6e6e8..01ceeb2` diff | Diff inspection | Done |
| Secret/private-data scan of `7f6e6e8..01ceeb2` | Diff review | Done |
