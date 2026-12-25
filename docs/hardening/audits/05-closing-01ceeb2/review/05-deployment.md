# Pass 4: Deployment & Release Readiness (`2.0.0`)

## 1. Packed Tarball Inspection (`pnpm build && npm pack`)

Built from `01ceeb2` with `tsup` into `/tmp/audit05-pack/pack/dist` and packed via `npm pack --ignore-scripts --json`:

- **Tarball:** `dart_bindgen-2.0.0.tgz`
- **File count:** 14 files (matches `docs/procedures/release.md:19`: "14 files, about 740 kB unpacked, for `2.0.0`")
- **Compressed / unpacked size:** 186,180 bytes / 762,546 bytes (~745 KiB unpacked)
- **Contents:**
  - `LICENSE` (11,370 B), `README.md` (48,719 B), `package.json` (3,843 B)
  - `dist/cli.js` (13,407 B), `dist/cliWatch-HYBEKPXY.js` (37,872 B)
  - `dist/index.js` (419 B), `dist/index.d.ts` (5,422 B)
  - `dist/node.js` (325 B), `dist/node.d.ts` (3,162 B)
  - `dist/types-DAwa8R_S.d.ts` (14,685 B)
  - 4 shared chunks (`chunk-NBU4UQ4O.js`, `chunk-NZLOXQ54.js`, `chunk-RKPZLIOY.js`, `chunk-YZLVMOBB.js`)
- **Exclusions verified:** no `src/`, `test/`, `def_files/`, `tools/`, `docs/`, `.map`, or `@viz-js/viz` (`D-13`), no `pnpm-workspace.yaml` (`files: ["dist"]`). **Verified correct** (runtime).

## 2. Out-of-Repo Smoke Tests (`docs/procedures/release.md` Step 2)

Unpacked `dart_bindgen-2.0.0.tgz` into `/tmp/audit05-pack/consumer/node_modules/dart_bindgen` (linking only the 3 runtime dependencies `ts-morph`, `fast-glob`, `yargs`):

1. **CLI `--version`:** printed `2.0.0` (exit 0).
2. **CLI generation (default target):** `node node_modules/dart_bindgen/dist/cli.js -d .../def_files/h3/h3.d.ts -o out` succeeded in 221 ms, emitting `out/h3.dart` (15,035 B, `dart:js_interop` extension types).
3. **Library API (`dart_bindgen` + `dart_bindgen/node`):** `generate({ fileSystem: createNodeFileSystem(), inputs })` + `writeFiles(result.files, "api-out")` printed `API: true [ 'h3.dart' ] ts: 6.0.2 hasExtensionType: true`.
4. **CLI vs API byte-identity:** `diff -u out/h3.dart api-out/h3.dart` returned empty (exit 0).
5. **Browser bundle in headless Chrome (`pnpm test:browser`):** passed (`h3`, `Leaflet`, `Leaflet + geojson` in both `package:js` and `js_interop`, 79–178 ms each, byte-identical to Node, zero console output, no Node shims).
6. **Public API packaging guards (`test/api/package.test.ts`):** all 18 tests passed (deep imports and `require()` blocked with `ERR_PACKAGE_PATH_NOT_EXPORTED`, zero compiler types in `.d.ts`, `index.js` imports only `ts-morph`, `node.js` imports only `fast-glob`/`fs`/`fs/promises`/`path`, consumer typechecks under `Bundler` and `NodeNext` with `skipLibCheck: false`, all 6 README library examples typecheck).

**Result:** **Verified correct** (runtime).

## 3. Release Metadata & Cross-Platform Deployment Notes

- **`package.json`:** `version` is `2.0.0`, `main: "./dist/index.js"`, `types: "./dist/index.d.ts"`, `exports` restricts to `.`, `./node`, `./package.json`, `sideEffects: false`, `engines.node: "^22.12.0 || >=24"`. **Verified correct** (static).
- **`CHANGELOG.md`:** Still headed `## [Unreleased]` (release date intentionally pending until tag/release PR, as noted in `00_REQUEST.md`). Must be updated to `## [2.0.0] — YYYY-MM-DD` before publishing.
- **`docs/procedures/release.md`:** Updated accurately for `2.0.0` (14 files, ~740 kB unpacked, includes both CLI and library API smoke tests). **Verified correct** (static + runtime).
- **Linux / Node 22 watch (`VFY-004`):** `src/cliWatch.ts:99-128` opens per-link-directory watchers on Linux (and closes/reopens them when directory `ino:birthtimeMs` changes) for `node_modules` links. **Unverified at runtime on Linux/Node 22** from this macOS host; code inspection + macOS live test identified `CL5-005` (`readsThrough`/`linked` uncanonicalized path mismatch under symlinked roots, and `linkPaths()` omitting relative-import symlinks).
- **Windows CLI path formatting (`RC2-019` part 4):** Checked via unit/runtime execution with `platform = "win32"` on macOS; actual Windows host execution **Unverified**; regex defects documented in `CL5-009`.

## Coverage Table (Pass 4)

| Target | Method | Status |
|---|---|---|
| `package.json`, `pnpm-workspace.yaml`, `docs/procedures/release.md` | Full read | Done |
| `tsup` build + `npm pack --ignore-scripts --json` + tarball listing | Executed into `/tmp/audit05-pack` | Done |
| Out-of-repo CLI + library API smoke test | Executed in `/tmp/audit05-pack/consumer` | Done |
| `test/api/package.test.ts` (18 tests) & `pnpm test:browser` (headless Chrome) | Executed | Done |
| Linux/Node 22 & Windows live execution | Static inspection + platform-param simulation (live host OS not available) | Unverified on target OS |
