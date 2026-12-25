# Pass 5: Security and Dependency Review

**Audited commit:** `7f6e6e8`.
**Scope:** Trust boundaries of the new `2.0.0` library API (`dart_bindgen`, `dart_bindgen/node`), code-generation injection on hostile inputs across new `2.0.0` code paths, secrets/private-data exposure in the working tree and `v1.1.1..HEAD` git history, and npm dependency advisories.

---

## 1. Trust Boundaries & Path Traversal

1. **`writeFiles(files, directory)` arbitrary path write (`RC2-013`, High, runtime-verified):**
   - `src/api/node.ts:126` computes `const target = path.join(root, ...file.path.split("/"))` with no containment check (`isInside(root, target)`).
   - Passing `{ path: "../escaped.dart", content: "..." }` writes outside `directory` (runtime-confirmed).
   - Compounded by `deriveOutputPath` emitting absolute Windows drive paths (`D:/lib/dep.dart`) on cross-drive dependencies (`RC2-013`) and relative `../` segments for out-of-`basePath` dependencies: even callers passing genuine `generate()` output into `writeFiles()` can write outside `directory` or fail on Windows.
2. **`linkPackage(fileSystem, name, files)` scoped-name traversal (`RC2-013`, High, runtime-verified):**
   - `src/api/memory.ts:116` validates `name` with `/^(@[^/\s]+\/)?[^/\s]+$/` and rejects `"."`/`".."` only via `name === "." || name === ".."`, missing scoped names whose package segment is `".."` or `"."` (`"@scope/.."`).
   - Runtime-confirmed: `linkPackage(fs, "@scope/..", { "evil.d.ts": "..." })` succeeds and writes `/node_modules/evil.d.ts`, escaping the package directory despite `test/api/memory.test.ts:77` claiming to refuse escapes.

---

## 2. Hostile-Input Code Injection Probes (New `2.0.0` Paths)

Tested adversarial `.d.ts` inputs and options against all new `2.0.0` emitters (`OVL`, `I-04`, `PJS`, `EXP`):
- **String-literal overload keys with `*/`, `$`, `'`, `"`, `\n` (`probes2` P12a):** **Verified correct** (runtime) — sanitized to `on_aBC`, analyzed and compiled cleanly under `dart analyze` + `dart2js`.
- **Inferred types with `*/` in object-literal keys (`probes2` P12a):** **Verified correct** (runtime) — emitted inside `///` doc comments safely, analyzed and compiled cleanly.
- **PJS `BOUND_WIDENED` and `js_interop` bound block comments containing `*/` and `/*` (`probes3` 2):** **Verified correct** (runtime) — sanitized to `* /` and `/ *` (`/* TypeScript: { "a * / void evil() {} / *": number } */`), preventing comment breakout in both backends.
- **Hostile `--js-root` (`'foo"); void evil() {} //'`, `probes2` P12b & `probes3` 2b):** **Verified correct** (runtime) — both `js_interop` (`dart:js_interop_unsafe` `globalContext.getProperty`) and `package:js` (`js_util.getProperty`) fall back from `@JS` path to escaped string literal (`dartString`), preventing code injection; both pass `dart analyze`.

---

## 3. Secrets & Private Data Scan

- **Current tree + `v1.1.1..HEAD` git history (`git log -p v1.1.1..HEAD -- ':!pnpm-lock.yaml'`):**
  - Credential/token/key pattern scan (`ghp_`, `github_pat_`, `AKIA*`, `sk-*`, private key headers, Bearer tokens): **Verified correct** — **0 hits**.
  - AI attribution scan (D-04) across commits, `src/`, `tools/`, `test/`, public docs: **Verified correct** — **0 hits**.
  - Local machine paths / hostnames: **0 hits** in `src/`, `tools/`, `test/`, `README.md`, `CHANGELOG.md`; no user home paths (`/Users/...`) or build hostnames (`linuxbox`/`winbox`/`homelab`) anywhere. Internal milestone briefs (`docs/milestones/{EXP,I-04,I-08,I-09,I-10,I-20,OVL,PJS,BND-2}.md`) still reference local scratch paths `<the pinned 26 packages>` and `/tmp/bnd2-work/repro/` (noted in `RC2-023`).
- **Privacy / data flows:** `dart_bindgen` performs zero network I/O at runtime (confirmed statically across `src/`).

---

## 4. Dependency Vulnerabilities (`pnpm audit --json`)

Runtime audit against npm advisory database (`RC2-021`, Medium):

| Scope | Package | Version | Advisory | Severity | Fix Available |
|---|---|---|---|---|---|
| **Production** (`ts-morph > @ts-morph/common > minimatch`) | `minimatch` | `10.2.6` | `GHSA-g3hv-75wg-m249` (`CVE-2026-118764`, DoS via globparts amplification) | **Moderate** | Update `@ts-morph/common` to `0.29.1` (note: `CA-20` deferral trigger has now fired) |
| **Production** (`ts-morph > @ts-morph/common > minimatch`) | `minimatch` | `10.2.6` | `GHSA-c859-jr93-m5j4` (`minimatch.escape()` mismatch) | **Moderate** | Update `@ts-morph/common` to `0.29.1` (**new** since `CA-20`) |
| **Dev only** (`vitest > vite`) | `vite` | `7.3.7` | `GHSA-p4f5-76q4-ffq7` (Network-exposed dev server RCE) | **Critical** (dev-only, not shipped) | Upgrade `vite` (review breaking range) |
| **Dev only** (`jsdom > ws`) | `ws` | `8.22.1` | `GHSA-37g9-w4hg-h9qr` (`CVE-2026-140009`, Pong buffer DoS) | **High** (dev-only, not shipped) | Update `ws` to `8.23.4` |
| **Dev only** (`jsdom > parse5`) | `parse5` | `7.3.0` | `GHSA-wp8c-jm64-5g84` (Surrogate pairing DoS) | **High** (dev-only, not shipped) | Upgrade `parse5` (review) |

---

## 5. Coverage Table (Pass 5)

| Check | Scope | Method | Status |
|---|---|---|---|
| Path traversal & API trust boundaries | `src/api/{node,memory,paths}.ts`, `src/paths.ts` | Static review + runtime PoC (`RC2-013`) | Verified |
| Hostile input injection | OVL literals, I-04 types, PJS/js_interop block comments, `--js-root` | Runtime probes + `dart analyze` + `dart2js` | Verified |
| Secrets / private data / D-04 attribution | Current tree + full `v1.1.1..HEAD` git log diff | Regex scan across diffs and files | Verified |
| Dependency vulnerabilities | `package.json`, `pnpm-lock.yaml` | `pnpm audit --json` + `pnpm --prod audit --json` | Verified |
