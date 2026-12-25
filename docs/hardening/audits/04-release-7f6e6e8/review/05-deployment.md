# Pass 4: Deployment and Release Readiness

**Audited commit:** `7f6e6e8`.
**Checks executed:** Clean `tsup` build into `/tmp/audit04-pack/dist`, `npm pack --ignore-scripts` tarball inspection, out-of-repo tarball unpack & ESM/CLI smoke test, `package.json` exports/types/bin/engines/sideEffects verification, CI workflow review, upgrade-guide review (`README.md`, `CHANGELOG.md`, `docs/procedures/release.md`).

---

## 1. Build & Package Artifact Verification

- **TypeScript typecheck (`pnpm exec tsc --noEmit` & `pnpm exec tsc -p tsconfig.core.json --noEmit`):** **Verified correct** (runtime: both exit 0, 0 errors).
- **Bundle build (`tsup --out-dir /tmp/audit04-pack/dist`):** **Verified correct** (runtime: clean build, 11 files in `dist/`).
- **Tarball contents (`npm pack --ignore-scripts`):** **Verified correct** — 14 files, 177.8 kB packed / 728.0 kB unpacked:
  - `LICENSE`, `README.md`, `package.json`
  - `dist/index.js`, `dist/index.d.ts`, `dist/node.js`, `dist/node.d.ts`, `dist/types-_YUuSH4H.d.ts`
  - `dist/cli.js` (executable `#!/usr/bin/env node`), `dist/cliWatch-*.js`, 4 shared chunks (`chunk-*.js`).
  - Zero test files, zero `def_files/`, zero `tools/`, zero `docs/` leaked into tarball.
- **Out-of-repo smoke test (`/tmp/audit04-smoke/app/package`):** **Verified correct** (runtime):
  - `import(".../dist/index.js")`: `generate()` produces `a.dart` (`ok: true`), `getStandardLibrary()` returns TypeScript `6.0.2`.
  - `import(".../dist/node.js")`: exports all 7 documented symbols (`collectInputs`, `createNodeFileSystem`, `currentPathFlavor`, `fromCorePath`, `isGlobPattern`, `toCorePath`, `writeFiles`).
  - `node .../dist/cli.js --version` and `--help`: exits 0, shows `js_interop` as default target and documents `--root-is-default`.
- **`package.json` metadata:**
  - `exports`: `.` (`index.js` / `index.d.ts`), `./node` (`node.js` / `node.d.ts`) — **Verified correct**.
  - `sideEffects: false`: inspected `dist/index.js` and `dist/node.js` — pure re-exports, no import-time side effects — **Verified correct**.
  - `engines.node`: `>=20.0.0` — **Verified correct**.
  - `version`: currently **`1.1.1`** (expected pre-release; must be bumped to `2.0.0` and `CHANGELOG.md` `[Unreleased]` promoted per `docs/procedures/release.md` before tagging).
- **Published `.d.ts` declarations (`dist/index.d.ts`, `dist/node.d.ts`, `dist/types-*.d.ts`):**
  - Zero `ts-morph`, `typescript`, or internal IR types leaked into public signatures — **Verified correct** (D-40).
  - Public types freeze internal pipeline enums/strings (`ResolutionStrategy`, `LinkStateName`); noted as design critique in `03_IVI.md`.

---

## 2. CI & Release Procedure Review

- **`.github/workflows/ci.yml`:**
  - Explicit minimal `permissions: { contents: read }` — **Verified correct**.
  - Actions pinned to full commit SHAs — **Verified correct**.
  - Runs on `push` (`main`, `dev`) and `pull_request` (`main`, `dev`).
  - Runs `tsc --noEmit`, `tsc -p tsconfig.core.json --noEmit`, `pnpm build`, `pnpm test`, `pnpm test:dart`, `pnpm test:e2e`, `pnpm test:incremental`, `pnpm browser-types`, `pnpm web-types`.
  - **Gap (observation, not a new release blocker):** CI runs only on `ubuntu-latest` (no Windows runner despite WFX making the suite pass on Windows) and does not run `test:parity`, `test:browser`, or `test:stress` automatically (those remain opt-in per `docs/process.md`).
- **`docs/procedures/release.md` (`RC2-023`):**
  - Line 19 still documents the `1.0.0` tarball size ("six files, about 450 kB unpacked, at 1.0.0"); actual `2.0.0` tarball is **14 files, 728 kB unpacked** (including the new library entry points and `.d.ts` files).
  - Release smoke-test instructions test only CLI `npx dart_bindgen`, not importing `dart_bindgen` or `dart_bindgen/node` from a consumer package.
- **Upgrade & Rollback Readiness (`README.md`, `CHANGELOG.md`):**
  - `README.md` "Upgrading to 2.0.0" covers the major breaking changes cleanly, EXCEPT the body of `README.md` contradicts it in three places (`RC2-020`: line 519 "9 of them", line 652 `I-04` limitation, line 496 `$helper`).
  - `CHANGELOG.md` `[Unreleased]` accurately lists breaking changes, additions, and fixes, though `RC2-001`..`RC2-012` affect features advertised in `CHANGELOG.md` (`--root-is-default`, OVL, EXP, I-20, PJS, watch `I-11` / `I-04`).
  - Rollback path (`npm i dart_bindgen@1`, D-44) is clearly documented.

---

## 3. Coverage Table (Pass 4)

| Target | How inspected | Status |
|---|---|---|
| `package.json`, `tsup.config.ts`, `.github/workflows/ci.yml`, `docs/procedures/release.md` | Full line-by-line read | Verified |
| `dist/` bundle + `.d.ts` files (`index.d.ts`, `node.d.ts`, `types-*.d.ts`) | Built cleanly into `/tmp/audit04-pack/dist` + full read | Verified |
| Packed tarball (`npm pack --ignore-scripts`) | Inspected file list + unpacked & executed CLI/API outside repo | Verified |
| Windows CI / live Windows runtime | Static review of `tools/tier.mjs`, `tools/dart.ts`, `src/reporting/path.ts`, `src/paths.ts`, `src/resolution/identities.ts` | **Unverified live on Windows** (macOS host only) |
| Live npm publish / GitHub Release | Out of scope (read-only audit) | Excluded per request |
